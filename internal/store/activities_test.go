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

func TestMigrateActivityNotes(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "travel.db"), slog.Default())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	_, err = s.DB.Exec(`DELETE FROM schema_migrations WHERE name='0006_activity_notes.sql';
 INSERT INTO users(id,email) VALUES(42,'user@example.org');
 INSERT INTO trips(id,owner_id,name) VALUES(42,42,'Spring');
 INSERT INTO activities(trip_id,details) VALUES
 (42,'{"notes":"Check access","metadata":{"grade":"5c","pitches":"4"}}'),
 (42,'{"metadata":{"distance_km":"180"}}'),
 (42,'{"notes":"Keep this","metadata":{}}');`)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.migrate(); err != nil {
		t.Fatal(err)
	}
	list, err := s.Activities(t.Context(), 42)
	if err != nil || len(list) != 3 {
		t.Fatalf("migration: %v, %v", err, list)
	}
	for i, want := range []string{"Check access\n\nFrench grade: 5c\nPitches: 4", "Distance (km): 180", "Keep this"} {
		if list[i].Notes != want {
			t.Errorf("got %q, want %q", list[i].Notes, want)
		}
	}
	var remaining int
	if err := s.DB.QueryRow("SELECT count(*) FROM activities WHERE json_type(details,'$.metadata') IS NOT NULL").Scan(&remaining); err != nil || remaining != 0 {
		t.Fatal("metadata remains", err)
	}
}
