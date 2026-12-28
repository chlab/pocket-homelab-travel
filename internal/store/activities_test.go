package store

import (
	"log/slog"
	"path/filepath"
	"testing"
)

func TestActivityUpgrade(t *testing.T) {
	path := filepath.Join(t.TempDir(), "travel.db")
	s, err := Open(path, slog.Default())
	if err != nil {
		t.Fatal(err)
	}
	_, err = s.DB.Exec(`DROP TABLE activity_places; DROP TABLE activities; DROP INDEX places_trip_id_id;
 DELETE FROM schema_migrations WHERE name='0005_activities.sql';
 INSERT INTO users(id,email) VALUES(42,'user@example.org');
 INSERT INTO trips(id,owner_id,name) VALUES(42,42,'Spring');
 INSERT INTO places(id,trip_id,name) VALUES(42,42,'Trailhead');`)
	if err != nil {
		t.Fatal(err)
	}
	s.Close()
	s, err = Open(path, slog.Default())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	var name string
	if err := s.DB.QueryRow("SELECT name FROM places WHERE id=42").Scan(&name); err != nil || name != "Trailhead" {
		t.Fatalf("existing place lost: %v", err)
	}
	if _, err := s.DB.Exec("INSERT INTO activities(trip_id,details) VALUES(42,'{}')"); err != nil {
		t.Fatal(err)
	}
}
