package store

import (
	"log/slog"
	"path/filepath"
	"testing"
)

func TestConvertEntryPlans(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "trial.db"), slog.Default())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	_, err = s.DB.Exec(`INSERT INTO users(id,email) VALUES(1,'example@example.org');
 INSERT INTO trips(id,owner_id,name,start_date,end_date) VALUES(1,1,'Summer','2021-03-02','2021-08-02');
 INSERT INTO lodging(trip_id,name,check_in,check_out) VALUES(1,'Base','2021-03-22','2021-06-20');
 INSERT INTO activities(id,trip_id,details) VALUES(1,1,'{"category":"hiking","max_days":16}'),(2,1,'{"category":"climbing","max_days":3}'),(3,1,'{"category":"canoeing"}');
 WITH RECURSIVE days(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM days WHERE n<16)
 INSERT INTO places(id,trip_id,name,day_date,notes) SELECT n,1,'Stage '||n,date('2021-05-30','+'||n||' days'),'Keep' FROM days;
 INSERT INTO overnights VALUES(1,'2021-06-01','Hut'),(1,'2021-06-15','Town');
 INSERT INTO places(id,trip_id,name,day_date) VALUES(17,1,'Crag','2021-03-08'),(18,1,'Crag','2021-03-09'),(19,1,'Paddle',''),(20,1,'Cafe','2021-03-08');
 INSERT INTO activity_entries SELECT 1,id,CASE WHEN id<=16 THEN 1 WHEN id<=18 THEN 2 ELSE 3 END,0 FROM places WHERE id<20;`)
	if err != nil {
		t.Fatal(err)
	}
	ctx := t.Context()
	for i := 0; i < 2; i++ {
		if _, err := s.DB.Exec("DELETE FROM schema_migrations WHERE name='0009_entry_plans.sql'"); err != nil {
			t.Fatal(err)
		}
		if err := s.migrate(); err != nil {
			t.Fatal(err)
		}
		list, err := s.Plans(ctx, 1)
		if err != nil || len(list) != 3 {
			t.Fatal(list, err)
		}
		p := list[2]
		if len(p.Sources) != 16 || len(p.Stages) != 16 || p.Start != "2021-05-31" || p.End != "2021-06-15" || p.Stages[1].Overnight != "Hut" {
			t.Fatal(p)
		}
	}
	nights, _ := s.Overnights(ctx, 1)
	stays, _ := s.ListLodging(ctx, 1)
	if len(nights) != 1 || nights["2021-06-15"] != "Town" || len(stays) != 1 {
		t.Fatal(nights, stays)
	}
	list, _ := s.Plans(ctx, 1)
	p := list[2]
	p.Start = "2021-06-04"
	p.End = "2021-06-19"
	trip := &Trip{ID: 1, StartDate: "2021-03-02", EndDate: "2021-08-02"}
	if err := s.ChangePlan(ctx, trip, &p, false, false); err != nil {
		t.Fatal(err)
	}
	row, err := s.GetPlace(ctx, 1, 2)
	if err != nil || row.DayDate != "2021-06-05" || row.Notes != "Keep" {
		t.Fatal(row, err)
	}
	p.Version++
	if err := s.ChangePlan(ctx, trip, &p, true, false); err != nil {
		t.Fatal(err)
	}
	row, _ = s.GetPlace(ctx, 1, 2)
	if row.DayDate != "" || row.Notes != "Keep" {
		t.Fatal(row)
	}
}
