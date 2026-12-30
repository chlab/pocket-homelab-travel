package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
)

var ErrReservationLinked = errors.New("unlink the activity from its reservations first")

type Reservation struct {
	ID           int64    `json:"id"`
	Title        string   `json:"title"`
	ActivityID   int64    `json:"activity_id"`
	URL          string   `json:"url"`
	Timezone     string   `json:"timezone"`
	Opens        string   `json:"opens"`
	CancelBy     string   `json:"cancel_by"`
	Target       string   `json:"target"`
	Alternatives []string `json:"alternatives"`
	Dependencies []int64  `json:"dependencies"`
	Status       string   `json:"status"`
	Confirmation string   `json:"confirmation"`
	Notes        string   `json:"notes"`
	Markers      bool     `json:"markers"`
	OpensUTC     string   `json:"opens_utc"`
	CancelUTC    string   `json:"cancel_utc"`
}
type Reservations struct {
	Version int           `json:"version"`
	Items   []Reservation `json:"items"`
}

func (s *Store) Reservations(ctx context.Context, trip int64) (Reservations, error) {
	v := Reservations{Items: []Reservation{}}
	var items []byte
	err := s.DB.QueryRowContext(ctx, "SELECT version,items FROM reservation_lists WHERE trip_id=?", trip).Scan(&v.Version, &items)
	if errors.Is(err, sql.ErrNoRows) {
		return v, nil
	}
	if err != nil {
		return v, err
	}
	err = json.Unmarshal(items, &v.Items)
	return v, err
}

func (s *Store) SaveReservations(ctx context.Context, trip int64, v Reservations) error {
	data, err := json.Marshal(v.Items)
	if err != nil {
		return err
	}
	query := "INSERT INTO reservation_lists(trip_id,version,items) VALUES(?,1,?) ON CONFLICT DO NOTHING"
	args := []any{trip, string(data)}
	if v.Version != 0 {
		query = "UPDATE reservation_lists SET items=?, version=version+1 WHERE trip_id=? AND version=?"
		args = []any{string(data), trip, v.Version}
	}
	r, err := s.DB.ExecContext(ctx, query, args...)
	if err != nil {
		return err
	}
	if n, _ := r.RowsAffected(); n != 1 {
		return ErrConflict
	}
	return nil
}
