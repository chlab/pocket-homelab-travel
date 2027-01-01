package server

import (
	"encoding/json"
	"fmt"
	"github.com/abjelosevic88/pocket-homelab-travel/internal/store"
	"math"
	"testing"
)

func TestSharedDrinks(t *testing.T) {
	h := newIsoHarness(t)
	trip := h.seedTrip(h.ownerTok, "Drinks", "demo")["trip"]
	base := fmt.Sprintf("/api/v1/trips/%d", trip)
	other := fmt.Sprintf("/api/v1/trips/%d", h.seedTrip(h.ownerTok, "Other", "demo")["trip"])
	call := func(token, method, path string, body any, want int) []byte {
		t.Helper()
		code, data := h.do(token, method, path, body)
		if code != want {
			t.Fatalf("%s %s: %d %s", method, path, code, data)
		}
		return data
	}
	person := map[string]string{"name": "Sam"}
	var p store.DrinkTracker
	json.Unmarshal(call(h.ownerTok, "POST", base+"/drink-trackers", person, 201), &p)
	call(h.ownerTok, "POST", base+"/drink-trackers", person, 409)
	call(h.ownerTok, "POST", base+"/drink-trackers", map[string]string{"name": "Alex"}, 201)
	d := store.Drink{TrackerID: p.ID, Label: "Beer", ML: 500, ABV: 5, Date: "2026-02-30"}
	call(h.ownerTok, "POST", base+"/drinks", d, 400)
	d.Date = "2026-02-28"
	call(h.ownerTok, "POST", other+"/drinks", d, 404)
	if err := h.st.SetTripMember(t.Context(), trip, h.member.ID, "editor"); err != nil {
		t.Fatal(err)
	}
	json.Unmarshal(call(h.memberTok, "POST", base+"/drinks", d, 201), &d)
	if math.Abs(d.Grams-19.725) > 1e-6 {
		t.Fatal(d)
	}
	path := fmt.Sprintf("/drinks/%d", d.ID)
	d.ML = 330
	call(h.ownerTok, "PUT", other+path, d, 404)
	call(h.ownerTok, "DELETE", other+path, nil, 404)
	call(h.ownerTok, "PUT", base+path, d, 200)
	if err := h.st.SetTripMember(t.Context(), trip, h.member.ID, "viewer"); err != nil {
		t.Fatal(err)
	}
	var list []store.DrinkTracker
	json.Unmarshal(call(h.memberTok, "GET", base+"/drinks", nil, 200), &list)
	if len(list) != 2 || len(list[0].Drinks) != 1 || list[0].Drinks[0].ML != 330 || len(list[1].Drinks) != 0 {
		t.Fatal(list)
	}
	call(h.memberTok, "DELETE", base+path, nil, 403)
	call(h.ownerTok, "DELETE", base+path, nil, 204)
}
