package store

import (
	"context"
	"database/sql"
	"errors"
)

type Drink struct {
	ID        int64   `json:"id"`
	TrackerID int64   `json:"tracker_id"`
	Date      string  `json:"date"`
	Label     string  `json:"label"`
	ML        float64 `json:"ml"`
	ABV       float64 `json:"abv"`
	Grams     float64 `json:"grams"`
}
type DrinkTracker struct {
	ID     int64   `json:"id"`
	Name   string  `json:"name"`
	Drinks []Drink `json:"drinks"`
}

func (s *Store) DrinkTrackers(ctx context.Context, trip int64) ([]DrinkTracker, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT t.id,t.name,coalesce(d.id,0),coalesce(d.date,''),coalesce(d.label,''),coalesce(d.ml,0),coalesce(d.abv,0),coalesce(d.grams,0)
 FROM drink_trackers t LEFT JOIN drinks d ON d.tracker_id=t.id
 WHERE t.trip_id=? ORDER BY t.id,d.date DESC,d.id DESC`, trip)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []DrinkTracker{}
	for rows.Next() {
		var t DrinkTracker
		var d Drink
		if err := rows.Scan(&t.ID, &t.Name, &d.ID, &d.Date, &d.Label, &d.ML, &d.ABV, &d.Grams); err != nil {
			return nil, err
		}
		if len(out) == 0 || out[len(out)-1].ID != t.ID {
			t.Drinks = []Drink{}
			out = append(out, t)
		}
		if d.ID != 0 {
			d.TrackerID = t.ID
			current := &out[len(out)-1]
			current.Drinks = append(current.Drinks, d)
		}
	}
	return out, rows.Err()
}

func (s *Store) NewDrinkTracker(ctx context.Context, trip int64, name string) (int64, error) {
	var id int64
	err := s.DB.QueryRowContext(ctx, "INSERT INTO drink_trackers(trip_id,name) VALUES(?,?) ON CONFLICT DO NOTHING RETURNING id", trip, name).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, ErrConflict
	}
	return id, err
}

func (s *Store) SaveDrink(ctx context.Context, trip int64, d *Drink, create bool) error {
	var row *sql.Row
	if create {
		row = s.DB.QueryRowContext(ctx, `INSERT INTO drinks(tracker_id,date,label,ml,abv)
 SELECT id,?,?,?,? FROM drink_trackers WHERE id=? AND trip_id=? RETURNING id,grams`, d.Date, d.Label, d.ML, d.ABV, d.TrackerID, trip)
	} else {
		row = s.DB.QueryRowContext(ctx, `UPDATE drinks SET date=?,label=?,ml=?,abv=?
 WHERE id=? AND tracker_id=? AND tracker_id IN (SELECT id FROM drink_trackers WHERE trip_id=?) RETURNING id,grams`, d.Date, d.Label, d.ML, d.ABV, d.ID, d.TrackerID, trip)
	}
	err := row.Scan(&d.ID, &d.Grams)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	return err
}

func (s *Store) DeleteDrink(ctx context.Context, trip, id int64) error {
	err := s.DB.QueryRowContext(ctx, `DELETE FROM drinks WHERE id=? AND tracker_id IN (SELECT id FROM drink_trackers WHERE trip_id=?) RETURNING id`, id, trip).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	return err
}
