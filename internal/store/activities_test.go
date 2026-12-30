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
	_, err = s.DB.Exec(`DELETE FROM schema_migrations WHERE name IN ('0012_options.sql','0014_quick_entries.sql'); DROP TABLE branches; DROP TABLE plan_sources; DROP TABLE plans;
 DELETE FROM schema_migrations WHERE name='0008_plans.sql';
 DROP TABLE related_activities; DROP VIEW activity_only; DROP TABLE activity_entries;
 DELETE FROM schema_migrations WHERE name IN ('0006_activity_notes.sql','0007_activity_entries.sql');
 DROP TABLE activity_places; DROP TABLE activities; DROP INDEX places_trip_id_id;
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

func TestActivityItineraryEntries(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "trip.db"), slog.Default())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	ctx := t.Context()
	_, err = s.DB.Exec(`INSERT INTO users(id,email) VALUES(1,'a@example.org');
 INSERT INTO trips(id,owner_id,name) VALUES(1,1,'Coast'),(2,1,'Other');
 INSERT INTO activities(id,trip_id,details) VALUES(1,1,'{}'),(2,1,'{}'),(3,1,'{}'),(4,2,'{}');
 INSERT INTO lodging(trip_id,name,check_in,check_out) VALUES(1,'Base','2021-03-22','2021-06-20');
 WITH RECURSIVE days(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM days WHERE n<16)
 INSERT INTO places(id,trip_id,name,day_date) SELECT n,1,'Trail',date('2021-05-30','+'||n||' days') FROM days;
 INSERT INTO places(id,trip_id,name,day_date) VALUES(17,1,'Crag','2021-03-10'),(18,1,'Crag','2021-03-13'),(19,1,'Paddle',''),(20,1,'Beach','');
 INSERT INTO activity_entries SELECT 1,id,CASE WHEN id<=16 THEN 1 WHEN id<=18 THEN 2 ELSE 3 END,0 FROM places WHERE id<20;`)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.DB.Exec("INSERT INTO activity_entries VALUES(1,20,4,0)"); err == nil {
		t.Fatal("foreign activity accepted")
	}
	places, err := s.ListPlaces(ctx, 1)
	if err != nil || len(places) != 1 || places[0].Name != "Beach" {
		t.Fatal(places, err)
	}
	entries, err := s.ActivityEntries(ctx, 1)
	if err != nil || len(entries) != 19 || entries[2].DayDate != "2021-05-31" || entries[17].DayDate != "2021-06-15" || entries[18].DayDate != "" {
		t.Fatal(entries, err)
	}
	if err := s.ReorderPlaces(ctx, 1, "2021-03-11", []int64{17}); err != nil {
		t.Fatal(err)
	}
	owners, err := s.EntryActivities(ctx, 1)
	if err != nil || owners[17] != 2 || owners[18] != 2 || owners[19] != 3 {
		t.Fatal(owners, err)
	}
	if err := s.DeleteActivity(ctx, 1, 2); err != nil {
		t.Fatal(err)
	}
	places, err = s.ListPlaces(ctx, 1)
	if err != nil || len(places) != 3 || places[0].DayDate != "2021-03-11" || places[1].DayDate != "2021-03-13" {
		t.Fatal(places, err)
	}
}
