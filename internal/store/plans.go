package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
)

type Stage struct {
	Offset      int     `json:"offset"`
	Title       string  `json:"title"`
	Description string  `json:"description"`
	Overnight   string  `json:"overnight"`
	PlaceIDs    []int64 `json:"place_ids"`
	Routes      []int64 `json:"routes"`
}

type Plan struct {
	BranchID   int64         `json:"branch_id"`
	ID         int64         `json:"id"`
	Title      string        `json:"title"`
	ActivityID int64         `json:"activity_id"`
	Start      string        `json:"start_date"`
	End        string        `json:"end_date"`
	StartTime  string        `json:"start_time"`
	EndTime    string        `json:"end_time"`
	Status     string        `json:"status"`
	Notes      string        `json:"notes"`
	Stages     []Stage       `json:"stages"`
	Version    int           `json:"version"`
	Sources    map[int64]int `json:"sources"`
}

var ErrInvalidPlan = errors.New("invalid plan")
var ErrBooked = errors.New("confirm changes to this booked plan")

func (s *Store) Plans(ctx context.Context, trip int64) ([]Plan, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT id,title,coalesce(activity_id,0),coalesce(branch_id,0),start_date,end_date,start_time,end_time,status,notes,stages,version,
 (SELECT json_group_object(entry_id,day_offset) FROM plan_sources WHERE plan_id=p.id)
 FROM plans p WHERE trip_id=? ORDER BY start_date,start_time,id`, trip)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Plan{}
	for rows.Next() {
		var p Plan
		var stages, sources []byte
		if err := rows.Scan(&p.ID, &p.Title, &p.ActivityID, &p.BranchID, &p.Start, &p.End, &p.StartTime, &p.EndTime, &p.Status, &p.Notes, &stages, &p.Version, &sources); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(stages, &p.Stages); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(sources, &p.Sources); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func validatePlan(ctx context.Context, tx *sql.Tx, t *Trip, p *Plan) error {
	start, e1 := time.Parse(time.DateOnly, p.Start)
	end, e2 := time.Parse(time.DateOnly, p.End)
	if e1 != nil || e2 != nil || end.Before(start) || p.Start < t.StartDate || p.End > t.EndDate {
		return fmt.Errorf("%w: choose dates inside the trip", ErrInvalidPlan)
	}
	for _, v := range []string{p.StartTime, p.EndTime} {
		if v != "" {
			if _, err := time.Parse("15:04", v); err != nil || len(v) != 5 {
				return ErrInvalidPlan
			}
		}
	}
	if p.Start == p.End && p.EndTime != "" && p.EndTime < p.StartTime {
		return ErrInvalidPlan
	}
	if !slices.Contains([]string{"tentative", "scheduled", "booked", "completed", "cancelled"}, p.Status) {
		return ErrInvalidPlan
	}
	check := func(id int64, place bool) error {
		query := "SELECT 1 FROM activities WHERE trip_id=? AND id=?"
		if place {
			query = "SELECT 1 FROM places WHERE trip_id=? AND id=? AND id NOT IN (SELECT entry_id FROM activity_only)"
		}
		var n int
		err := tx.QueryRowContext(ctx, query, t.ID, id).Scan(&n)
		if errors.Is(err, sql.ErrNoRows) {
			return fmt.Errorf("%w: unknown activity or place", ErrInvalidPlan)
		}
		return err
	}
	p.Title = strings.TrimSpace(p.Title)
	if p.ActivityID == 0 {
		if p.Title == "" {
			return fmt.Errorf("%w: enter a title", ErrInvalidPlan)
		}
	} else if p.Title != "" {
		return ErrInvalidPlan
	} else if err := check(p.ActivityID, false); err != nil {
		return err
	}
	if p.BranchID != 0 {
		var ok int
		err := tx.QueryRowContext(ctx, "SELECT 1 FROM branches WHERE id=? AND trip_id=? AND start_date<=? AND end_date>=?", p.BranchID, t.ID, p.Start, p.End).Scan(&ok)
		if err != nil {
			return fmt.Errorf("%w: visit must fit inside the selected alternative", ErrInvalidPlan)
		}
	}
	if p.Stages == nil {
		p.Stages = []Stage{}
	}
	last := -1
	for i := range p.Stages {
		d := &p.Stages[i]
		if d.Offset <= last || start.AddDate(0, 0, d.Offset).After(end) {
			return fmt.Errorf("%w: stages must be in order and inside the plan", ErrInvalidPlan)
		}
		last = d.Offset
		if d.PlaceIDs == nil {
			d.PlaceIDs = []int64{}
		}
		if d.Routes == nil {
			d.Routes = []int64{}
		}
		if p.ActivityID == 0 && (len(d.PlaceIDs) > 0 || len(d.Routes) > 0) {
			return ErrInvalidPlan
		}
		for _, id := range d.PlaceIDs {
			if err := check(id, true); err != nil {
				return err
			}
		}
		for _, id := range d.Routes {
			if id == p.ActivityID {
				return ErrInvalidPlan
			}
			if err := check(id, false); err != nil {
				return err
			}
		}
	}
	return nil
}

// ChangePlan holds the version check and all linked itinerary edits in one transaction.
func (s *Store) ChangePlan(ctx context.Context, t *Trip, p *Plan, remove, confirmed bool) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if p.ID != 0 {
		var status string
		var version int
		var activity int64
		var lastOffset int
		err := tx.QueryRowContext(ctx, `SELECT status,version,coalesce(activity_id,0),coalesce((SELECT max(day_offset) FROM plan_sources WHERE plan_id=plans.id),0)
 FROM plans WHERE trip_id=? AND id=?`, t.ID, p.ID).Scan(&status, &version, &activity, &lastOffset)
		if err != nil {
			return notFound(err)
		}
		if version != p.Version {
			return ErrConflict
		}
		if status == "booked" && !confirmed {
			return ErrBooked
		}
		if !remove {
			if p.ActivityID != activity {
				return ErrInvalidPlan
			}
			if start, err := time.Parse(time.DateOnly, p.Start); err == nil && start.AddDate(0, 0, lastOffset).Format(time.DateOnly) > p.End {
				return fmt.Errorf("%w: keep all imported days", ErrInvalidPlan)
			}
		}
	}
	if remove {
		if _, err = tx.ExecContext(ctx, `UPDATE places SET day_date='', status='idea',updated_at=? WHERE trip_id=? AND id IN (SELECT entry_id FROM plan_sources WHERE plan_id=?)`, Now(), t.ID, p.ID); err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, "DELETE FROM plans WHERE trip_id=? AND id=?", t.ID, p.ID)
	} else {
		if err := validatePlan(ctx, tx, t, p); err != nil {
			return err
		}
		stages, err2 := json.Marshal(p.Stages)
		if err2 != nil {
			return err2
		}
		if p.ID == 0 {
			res, e := tx.ExecContext(ctx, `INSERT INTO plans(trip_id,title,activity_id,start_date,end_date,start_time,end_time,status,notes,stages,branch_id) VALUES(?,?,nullif(?,0),?,?,?,?,?,?,?,nullif(?,0))`, t.ID, p.Title, p.ActivityID, p.Start, p.End, p.StartTime, p.EndTime, p.Status, p.Notes, string(stages), p.BranchID)
			if e != nil {
				return e
			}
			p.ID, err = res.LastInsertId()
		} else {
			_, err = tx.ExecContext(ctx, `UPDATE plans SET title=?,start_date=?,end_date=?,start_time=?,end_time=?,status=?,notes=?,stages=?,branch_id=nullif(?,0),version=version+1 WHERE trip_id=? AND id=?`, p.Title, p.Start, p.End, p.StartTime, p.EndTime, p.Status, p.Notes, string(stages), p.BranchID, t.ID, p.ID)
			if err == nil {
				_, err = tx.ExecContext(ctx, `UPDATE places SET day_date=date(?, '+'||s.day_offset||' days'), updated_at=? FROM plan_sources s WHERE places.id=s.entry_id AND places.trip_id=? AND s.plan_id=?`, p.Start, Now(), t.ID, p.ID)
			}
		}
	}
	if err != nil {
		return err
	}
	return tx.Commit()
}
