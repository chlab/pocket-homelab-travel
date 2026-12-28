package server

import (
	"encoding/json"
	"fmt"
	"testing"
)

func TestOvernightOverride(t *testing.T) {
	h := newIsoHarness(t)
	ids := h.seedTrip(h.ownerTok, "Spring", "example")
	base := fmt.Sprintf("/api/v1/trips/%d", ids["trip"])
	put := func(tok, day, value string) int {
		code, _ := h.do(tok, "PUT", base+"/overnights/"+day, map[string]string{"location": value})
		return code
	}
	const day = "2026-05-02"
	if put(h.memberTok, day, "Other") == 200 || put(h.ownerTok, "2026-05-06", "Outside") != 400 {
		t.Fatal("invalid write accepted")
	}
	for _, name := range []string{"Tent", "Hut", ""} {
		if code := put(h.ownerTok, day, name); code != 200 {
			t.Fatalf("write returned %d", code)
		}
		code, data := h.do(h.ownerTok, "GET", base+"/overview", nil)
		var view struct {
			Overnights map[string]string
			Lodging    []any
		}
		if code != 200 || json.Unmarshal(data, &view) != nil || view.Overnights[day] != name || len(view.Lodging) != 1 || name == "" && len(view.Overnights) != 0 {
			t.Fatalf("unexpected overview %d %+v", code, view)
		}
	}
}
