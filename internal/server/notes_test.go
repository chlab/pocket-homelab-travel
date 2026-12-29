package server

import (
	"encoding/json"
	"fmt"
	"testing"

	"github.com/abjelosevic88/pocket-homelab-travel/internal/store"
)

func TestNotesAndTags(t *testing.T) {
	h := newIsoHarness(t)
	trip := h.seedTrip(h.ownerTok, "Notes", "demo")["trip"]
	other := h.seedTrip(h.ownerTok, "Other", "demo")["trip"]
	base := fmt.Sprintf("/api/v1/trips/%d", trip)
	second := fmt.Sprintf("/api/v1/trips/%d", other)
	call := func(method, path string, body any, want int) []byte {
		t.Helper()
		code, data := h.do(h.ownerTok, method, path, body)
		if code != want {
			t.Fatalf("%s %s: %d %s", method, path, code, data)
		}
		return data
	}
	n := store.TripNote{Title: " Car ", Body: "## Options\n\n|A|B|\n|-|-|\n|1|2|\n"}
	if code, _ := h.do(h.memberTok, "POST", base+"/notes", n); code < 400 {
		t.Fatal("unauthorized write")
	}
	call("POST", base+"/notes", store.TripNote{Title: " "}, 400)
	var saved store.TripNote
	if err := json.Unmarshal(call("POST", base+"/notes", n, 201), &saved); err != nil || saved.Body != n.Body || saved.Title != "Car" || saved.Revision != 1 {
		t.Fatal(saved, err)
	}
	path := fmt.Sprintf("/notes/%d", saved.ID)
	saved.Body += "**Edited**"
	call("PUT", second+path, saved, 409)
	call("DELETE", second+path, nil, 204)
	call("PUT", base+path, saved, 200)
	call("PUT", base+path, n, 409)
	list := h.create(h.ownerTok, base+"/checklists", map[string]any{"name": "Drive", "items": []string{"Check"}, "tags": []string{"Car"}})
	tags := fmt.Sprintf("/checklists/%d/tags", list)
	body := map[string]any{"tags": []string{" Car ", "car", "", "Gear"}}
	if code, _ := h.do(h.memberTok, "PUT", base+tags, body); code < 400 {
		t.Fatal("unauthorized tagging")
	}
	call("PUT", second+tags, body, 404)
	call("PUT", base+tags, body, 200)
	var ov struct {
		Notes      []store.TripNote
		Checklists []store.Checklist
	}
	if err := json.Unmarshal(call("GET", base+"/overview", nil, 200), &ov); err != nil {
		t.Fatal(err)
	}
	if len(ov.Notes) != 1 || ov.Notes[0].Body != saved.Body {
		t.Fatal(ov.Notes)
	}
	c := ov.Checklists[len(ov.Checklists)-1]
	if fmt.Sprint(c.Tags) != "[Car Gear]" || len(c.Items) != 1 || c.Items[0].Text != "Check" {
		t.Fatal(c)
	}
	call("PUT", base+tags, map[string]any{"tags": []string{}}, 200)
	call("DELETE", base+path, nil, 204)
	if notes, err := h.st.ListNotes(t.Context(), trip); err != nil || len(notes) != 0 {
		t.Fatal(notes, err)
	}
}
