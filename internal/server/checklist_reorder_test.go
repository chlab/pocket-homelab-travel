package server

import (
	"encoding/json"
	"slices"
	"testing"
)

func TestChecklistReorder(t *testing.T) {
	h := newIsoHarness(t)
	trip := h.create(h.ownerTok, "/api/v1/trips", map[string]string{"name": "Test trip"})
	base := "/api/v1/trips/" + itoa(trip)
	first := h.create(h.ownerTok, base+"/checklists", map[string]any{"name": "First", "tags": []string{"Car"}, "items": []string{"Fuel"}})
	second := h.create(h.ownerTok, base+"/checklists", map[string]string{"name": "Second"})
	other := h.create(h.ownerTok, "/api/v1/trips", map[string]string{"name": "Other"})
	foreign := h.create(h.ownerTok, "/api/v1/trips/"+itoa(other)+"/checklists", map[string]string{"name": "Private"})
	lists, err := h.st.ListChecklists(t.Context(), trip)
	if err != nil {
		t.Fatal(err)
	}
	var before []int64
	for _, list := range lists {
		before = append(before, list.ID)
	}
	after := slices.Clone(before)
	after[0], after[len(after)-1] = second, after[0]
	reorder := func(token string, prev, next []int64, want int) {
		t.Helper()
		code, b := h.do(token, "PUT", base+"/checklists/reorder", map[string][]int64{"previous": prev, "ids": next})
		if code != want {
			t.Fatalf("expected %d, got %d %s", want, code, b)
		}
	}
	if err := h.st.SetTripMember(t.Context(), trip, h.member.ID, "viewer"); err != nil {
		t.Fatal(err)
	}
	reorder(h.memberTok, before, after, 403)
	reorder(h.ownerTok, before, after[:1], 400)
	reorder(h.ownerTok, before[:1], before[:1], 409)
	invalid := slices.Clone(after)
	invalid[0] = foreign
	reorder(h.ownerTok, before, invalid, 400)
	reorder(h.ownerTok, invalid, invalid, 409)
	invalid[0] = first
	reorder(h.ownerTok, before, invalid, 400)
	reorder(h.ownerTok, before, after, 204)
	reorder(h.ownerTok, before, before, 409)
	_, b := h.do(h.ownerTok, "GET", base+"/export/trip.json", nil)
	var ex TripExport
	if err := json.Unmarshal(b, &ex); err != nil {
		t.Fatal(err)
	}
	for _, id := range []int64{trip, h.create(h.ownerTok, "/api/v1/import/trip", ex), h.create(h.ownerTok, base+"/duplicate", map[string]string{"name": "Copy"})} {
		got, err := h.st.ListChecklists(t.Context(), id)
		if err != nil || len(got) != len(after) {
			t.Fatal(got, err)
		}
		if got[0].Name != "Second" || got[len(got)-1].Name != lists[0].Name {
			t.Fatal("incorrect order", got)
		}
		for i, c := range got {
			if c.SortOrder != i+1 || id == trip && c.ID != after[i] {
				t.Fatal("incorrect position", c)
			}
			if c.Name == "First" && (!slices.Equal(c.Tags, []string{"Car"}) || len(c.Items) != 1 || c.Items[0].Text != "Fuel") {
				t.Fatal("contents changed", c)
			}
		}
	}
}
