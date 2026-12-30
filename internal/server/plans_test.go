package server

import (
	"encoding/json"
	"fmt"
	"testing"

	"github.com/abjelosevic88/pocket-homelab-travel/internal/store"
)

func TestPlans(t *testing.T) {
	h := newIsoHarness(t)
	tr := h.create(h.ownerTok, "/api/v1/trips", map[string]any{"name": "Summer", "start_date": "2021-03-02", "end_date": "2021-08-02", "currency": "CAD"})
	base := fmt.Sprintf("/api/v1/trips/%d", tr)
	a := h.create(h.ownerTok, base+"/activities", map[string]any{"name": "Trail", "category": "hiking"})
	call := func(method, suffix string, body any, expected int) []store.Plan {
		t.Helper()
		code, data := h.do(h.ownerTok, method, base+"/plans"+suffix, body)
		if code != expected {
			t.Fatalf("%s %s %d %s", method, suffix, code, data)
		}
		var plans []store.Plan
		if expected < 300 && json.Unmarshal(data, &plans) != nil {
			t.Fatal(string(data))
		}
		return plans
	}
	if code, _ := h.do(h.memberTok, "GET", base+"/plans", nil); code < 400 {
		t.Fatal("unauthorized access")
	}
	p := store.Plan{ActivityID: a, Start: "2021-05-29", End: "2021-06-13", Status: "scheduled", Stages: []store.Stage{{Offset: 15, Title: "Exit"}}}
	p = call("POST", "", p, 201)[0]
	orig := p
	path := fmt.Sprintf("/%d", p.ID)
	p.Start = "2021-06-28"
	p.End = "2021-07-13"
	p = call("PUT", path, p, 200)[0]
	if p.Stages[0].Offset != 15 || p.Version != 2 {
		t.Fatal(p)
	}
	call("PUT", path, orig, 409)
	p.End = p.Start
	call("PUT", path, p, 400)
	p.Stages = nil
	p.Status = "booked"
	visits := call("POST", "", p, 201)
	if len(visits) != 2 {
		t.Fatal(visits)
	}
	repeat := visits[1]
	repeat.Start = "2021-07-19"
	repeat.End = repeat.Start
	rp := fmt.Sprintf("/%d", repeat.ID)
	call("PUT", rp, repeat, 409)
	visits = call("PUT", rp+"?confirm=true", repeat, 200)
	if visits[0].Start != "2021-06-28" || visits[1].Start != repeat.Start {
		t.Fatal(visits)
	}
	call("DELETE", rp+"?version=2", nil, 409)
	if len(call("DELETE", rp+"?version=2&confirm=true", nil, 200)) != 1 {
		t.Fatal("wrong plan count")
	}
	if a, err := h.st.Activities(t.Context(), tr); err != nil || len(a) != 1 {
		t.Fatal("library lost")
	}
	p.Stages = []store.Stage{{Offset: 0, PlaceIDs: []int64{9999}}}
	call("POST", "", p, 400)
}

func TestQuickEntry(t *testing.T) {
	h := newIsoHarness(t)
	trip := h.create(h.ownerTok, "/api/v1/trips", map[string]any{"name": "Summer", "start_date": "2021-03-01", "end_date": "2021-03-31", "currency": "CAD"})
	base := fmt.Sprintf("/api/v1/trips/%d", trip)
	a := h.create(h.ownerTok, base+"/activities", map[string]any{"name": "Trail", "category": "hiking"})
	call := func(method, path string, p store.Plan, want int) []store.Plan {
		t.Helper()
		code, data := h.do(h.ownerTok, method, base+"/plans"+path, p)
		if code != want {
			t.Fatalf("%d %s", code, data)
		}
		var plans []store.Plan
		if want < 300 && json.Unmarshal(data, &plans) != nil {
			t.Fatal(string(data))
		}
		return plans
	}
	p := store.Plan{Start: "2021-03-09", End: "2021-03-10", Status: "scheduled", Title: "  "}
	call("POST", "", p, 400)
	p.Title = "  Test drives "
	p.ActivityID = a
	call("POST", "", p, 400)
	p.ActivityID = 0
	if _, err := h.st.DB.Exec("INSERT INTO branches(id,trip_id,name,start_date,end_date) VALUES(1,?,'Short option','2021-03-09','2021-03-09')", trip); err != nil {
		t.Fatal(err)
	}
	p.BranchID = 1
	call("POST", "", p, 400)
	p.BranchID = 999
	call("POST", "", p, 400)
	p.BranchID = 0
	if code, data := h.do(h.ownerTok, "PUT", base+"/members", map[string]any{"members": []any{map[string]any{"user_id": h.member.ID, "role": "viewer"}}}); code != 200 {
		t.Fatal(string(data))
	}
	if code, _ := h.do(h.memberTok, "POST", base+"/plans", p); code != 403 {
		t.Fatal("unauthorized write")
	}
	p = call("POST", "", p, 201)[0]
	if p.Title != "Test drives" || p.ActivityID != 0 {
		t.Fatal(p)
	}
	path := fmt.Sprintf("/%d", p.ID)
	p.Title = "Return car"
	p.End = "2021-04-01"
	call("PUT", path, p, 400)
	p.End = p.Start
	p.Status = "booked"
	got := call("PUT", path, p, 200)[0]
	if got.Title != p.Title || got.Version != 2 {
		t.Fatal(got)
	}
	call("PUT", path, p, 409)
	got.ActivityID = a
	got.Title = ""
	call("PUT", path+"?confirm=true", got, 400)
	call("DELETE", path+"?version=2", p, 409)
	if len(call("DELETE", path+"?version=2&confirm=true", p, 200)) != 0 {
		t.Fatal("entry not removed")
	}
}
