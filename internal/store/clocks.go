package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
)

type Clock struct {
	Label string `json:"label"`
	Zone  string `json:"zone"`
}
type WorldClocks struct {
	Mode  string  `json:"mode"`
	Items []Clock `json:"items"`
}

func clockKey(tripID int64) string { return fmt.Sprintf("world_clocks:%d", tripID) }

func (s *Store) WorldClocks(ctx context.Context, userID, tripID int64) (WorldClocks, error) {
	var raw string
	var clocks WorldClocks
	err := s.DB.QueryRowContext(ctx, "SELECT value FROM user_settings WHERE user_id=? AND key=?", userID, clockKey(tripID)).Scan(&raw)
	if err == sql.ErrNoRows {
		return WorldClocks{Mode: "smart", Items: []Clock{}}, nil
	}
	if err == nil {
		err = json.Unmarshal([]byte(raw), &clocks)
	}
	return clocks, err
}

func (s *Store) SaveWorldClocks(ctx context.Context, userID, tripID int64, clocks WorldClocks) error {
	raw, err := json.Marshal(clocks)
	if err != nil {
		return err
	}
	return s.MarkUserSetting(ctx, userID, clockKey(tripID), string(raw))
}
