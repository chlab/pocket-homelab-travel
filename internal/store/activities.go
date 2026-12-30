package store

import (
	"context"
	"encoding/json"
	"errors"
)

type ActivityDetails struct {
	From        string   `json:"window_start,omitempty"`
	To          string   `json:"window_end,omitempty"`
	Days        int      `json:"window_days,omitempty"`
	Name        string   `json:"name"`
	Icon        string   `json:"icon,omitempty"`
	Category    string   `json:"category"`
	Description string   `json:"description"`
	Region      string   `json:"region"`
	MinDays     float64  `json:"min_days"`
	MaxDays     float64  `json:"max_days"`
	BestMonths  []int    `json:"best_months"`
	Favourite   bool     `json:"favourite"`
	Booking     string   `json:"booking"`
	Links       []string `json:"links"`
	Verified    string   `json:"last_verified"`
	Notes       string   `json:"notes"`
	Difficulty  string   `json:"difficulty"`
	Credit      string   `json:"credit"`
}

type TripActivity struct {
	ActivityDetails
	ID           int64   `json:"id"`
	PlaceIDs     []int64 `json:"place_ids"`
	RelatedIDs   []int64 `json:"related_ids"`
	CoverVersion int64   `json:"cover_version"`
}

const relatedIDs = `(SELECT json_group_array(related_id) FROM related_activities WHERE trip_id=a.trip_id AND activity_id=a.id)`

var ErrActivityPlace = errors.New("invalid or repeated place for this trip")

func (s *Store) Activities(ctx context.Context, trip int64) ([]TripActivity, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT id,details,cover_version,`+relatedIDs+`,
 (SELECT json_group_array(place_id) FROM activity_places WHERE trip_id=a.trip_id AND activity_id=a.id)
 FROM activities a WHERE trip_id=? ORDER BY id`, trip)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []TripActivity{}
	for rows.Next() {
		var a TripActivity
		var details, ids, related []byte
		if err := rows.Scan(&a.ID, &details, &a.CoverVersion, &related, &ids); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(details, &a.ActivityDetails); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(ids, &a.PlaceIDs); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(related, &a.RelatedIDs); err != nil {
			return nil, err
		}
		list = append(list, a)
	}
	return list, rows.Err()
}

// A nil cover preserves the existing image. An empty slice removes it.
func (s *Store) SaveActivity(ctx context.Context, trip int64, a *TripActivity, cover []byte) error {
	data, err := json.Marshal(a.ActivityDetails)
	if err != nil {
		return err
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if a.ID == 0 {
		res, err := tx.ExecContext(ctx, "INSERT INTO activities(trip_id,details) VALUES(?,?)", trip, string(data))
		if err != nil {
			return err
		}
		a.ID, err = res.LastInsertId()
		if err != nil {
			return err
		}
	} else {
		res, err := tx.ExecContext(ctx, "UPDATE activities SET details=? WHERE trip_id=? AND id=?", string(data), trip, a.ID)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return ErrNotFound
		}
		if _, err := tx.ExecContext(ctx, "DELETE FROM activity_places WHERE trip_id=? AND activity_id=?", trip, a.ID); err != nil {
			return err
		}
	}
	for _, id := range a.PlaceIDs {
		res, err := tx.ExecContext(ctx, `INSERT OR IGNORE INTO activity_places(trip_id,activity_id,place_id)
 SELECT trip_id,?,id FROM places WHERE trip_id=? AND id=? AND id NOT IN (SELECT entry_id FROM activity_only)`, a.ID, trip, id)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return ErrActivityPlace
		}
	}
	if cover != nil {
		if len(cover) == 0 {
			cover = nil
		}
		if _, err := tx.ExecContext(ctx, `UPDATE activities SET cover=?, cover_version=CASE WHEN ? IS NULL THEN 0 ELSE cover_version+1 END WHERE trip_id=? AND id=?`, cover, cover, trip, a.ID); err != nil {
			return err
		}
	}
	var related []byte
	if err := tx.QueryRowContext(ctx, "SELECT cover_version,"+relatedIDs+" FROM activities a WHERE trip_id=? AND id=?", trip, a.ID).Scan(&a.CoverVersion, &related); err != nil {
		return err
	}
	if err := json.Unmarshal(related, &a.RelatedIDs); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Store) DeleteActivity(ctx context.Context, trip, id int64) error {
	var linked int
	if err := s.DB.QueryRowContext(ctx, `SELECT count(*) FROM reservation_lists,json_each(items) WHERE trip_id=? AND json_extract(value,'$.activity_id')=?`, trip, id).Scan(&linked); err != nil {
		return err
	}
	if linked > 0 {
		return ErrReservationLinked
	}
	res, err := s.DB.ExecContext(ctx, "DELETE FROM activities WHERE trip_id=? AND id=?", trip, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) ActivityCover(ctx context.Context, trip, id int64) ([]byte, error) {
	var data []byte
	err := s.DB.QueryRowContext(ctx, "SELECT cover FROM activities WHERE trip_id=? AND id=? AND cover IS NOT NULL", trip, id).Scan(&data)
	return data, err
}

// EntryActivities maps itinerary row IDs to their library activity.
func (s *Store) EntryActivities(ctx context.Context, tripID int64) (map[int64]int64, error) {
	rows, err := s.DB.QueryContext(ctx, "SELECT entry_id,activity_id FROM activity_entries WHERE trip_id=?", tripID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	owners := map[int64]int64{}
	for rows.Next() {
		var id, activity int64
		if err := rows.Scan(&id, &activity); err != nil {
			return nil, err
		}
		owners[id] = activity
	}
	return owners, rows.Err()
}
