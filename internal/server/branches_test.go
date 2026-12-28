package server

import (
	"encoding/json"
	"fmt"
	"github.com/abjelosevic88/pocket-homelab-travel/internal/store"
	"testing"
)

func TestAlternativeWindows(t *testing.T) {
	h := newIsoHarness(t)
	tr := h.seedTrip(h.ownerTok, "Options", "test")
	base := fmt.Sprintf("/api/v1/trips/%d", tr["trip"])
	a := map[string]any{"name": "Paddle", "category": "canoeing", "window_start": "2026-05-02", "window_end": "2026-05-05", "window_days": 2}
	id := h.create(h.ownerTok, base+"/activities", a)
	if plans, _ := h.st.Plans(t.Context(), tr["trip"]); len(plans) != 0 {
		t.Fatal("window created a plan")
	}
	a["window_days"] = 7
	if code, _ := h.do(h.ownerTok, "POST", base+"/activities", a); code != 400 {
		t.Fatal("bad window accepted")
	}
	for i := 1; i <= 2; i++ {
		code, data := h.do(h.ownerTok, "POST", base+"/branches", store.Branch{Name: fmt.Sprint(i), Notes: "Spare day", Start: "2026-05-02", End: "2026-05-05"})
		var branches []store.Branch
		if code != 200 || json.Unmarshal(data, &branches) != nil || len(branches) != i {
			t.Fatal(code, string(data))
		}
		b := branches[i-1]
		p := store.Plan{ActivityID: id, BranchID: b.ID, Start: b.Start, End: "2026-05-03", Notes: b.Name, Status: "booked", Stages: []store.Stage{{Overnight: b.Name}}}
		if code, data := h.do(h.ownerTok, "POST", base+"/plans", p); code != 201 {
			t.Fatal(code, string(data))
		}
		p.Start = "2026-05-01"
		if code, _ := h.do(h.ownerTok, "POST", base+"/plans", p); code != 400 {
			t.Fatal("out of bounds")
		}
		if code, _ := h.do(h.ownerTok, "DELETE", fmt.Sprintf("%s/branches/%d?revision=1", base, b.ID), nil); code != 409 {
			t.Fatal("deleted populated alternative")
		}
	}
	plans, err := h.st.Plans(t.Context(), tr["trip"])
	if err != nil || len(plans) != 2 || plans[0].BranchID == plans[1].BranchID || plans[0].Notes != "1" || plans[1].Stages[0].Overnight != "2" {
		t.Fatal(err, plans)
	}
}
