package server

import (
	"fmt"
	"strings"
	"testing"
)

func TestWorldClocks(t *testing.T) {
	h := newIsoHarness(t)
	base := fmt.Sprintf("/api/v1/trips/%d", h.seedTrip(h.ownerTok, "Test", "trail")["trip"])
	c := map[string]string{"label": "Home", "zone": "Europe/Zurich"}
	v := map[string]any{"mode": "smart", "items": []any{c}}
	save := func(token string, want int) {
		t.Helper()
		if code, b := h.do(token, "PUT", base+"/world-clocks", v); code != want {
			t.Fatal(code, string(b))
		}
	}
	save(h.memberTok, 404)
	if code, b := h.do(h.ownerTok, "PUT", base+"/members", map[string]any{"members": []any{map[string]any{"user_id": h.member.ID, "role": "viewer"}}}); code != 200 {
		t.Fatal(string(b))
	}
	save(h.memberTok, 200)
	c["zone"] = "Nowhere"
	save(h.memberTok, 400)
	for token, want := range map[string]bool{h.ownerTok: false, h.memberTok: true} {
		code, b := h.do(token, "GET", base+"/overview", nil)
		if code != 200 || strings.Contains(string(b), "Europe/Zurich") != want {
			t.Fatal("unexpected clock visibility", code, want)
		}
	}
}
