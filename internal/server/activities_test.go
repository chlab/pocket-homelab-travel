package server

import (
	"encoding/json"
	"fmt"
	"github.com/abjelosevic88/pocket-homelab-travel/internal/store"
	"testing"
)

func TestActivityLibrary(t *testing.T) {
	h := newIsoHarness(t)
	a := h.seedTrip(h.ownerTok, "Coast", "coast")
	b := h.seedTrip(h.ownerTok, "Island", "island")
	base := fmt.Sprintf("/api/v1/trips/%d", a["trip"])
	path := base + "/activities"
	input := map[string]any{"name": "Crag", "category": "climbing", "place_ids": []int64{a["place"]}}
	call := func(method, url string, body any, want int) []byte {
		t.Helper()
		code, data := h.do(h.ownerTok, method, url, body)
		if code != want {
			t.Fatalf("%s %s got %d %s", method, url, code, data)
		}
		return data
	}
	if code, _ := h.do(h.memberTok, "POST", path, input); code < 400 {
		t.Fatal("unauthorized write")
	}
	input["links"] = []string{"javascript:invalid"}
	call("POST", path, input, 400)
	delete(input, "links")
	input["cover"] = "bm90IGFuIGltYWdl"
	call("POST", path, input, 400)
	input["cover"] = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aOfoAAAAASUVORK5CYII="
	var act store.TripActivity
	if err := json.Unmarshal(call("POST", path, input, 201), &act); err != nil {
		t.Fatal(err)
	}
	item := fmt.Sprintf("%s/%d", path, act.ID)
	call("DELETE", fmt.Sprintf("/api/v1/trips/%d/activities/%d", b["trip"], act.ID), nil, 404)
	delete(input, "cover")
	call("GET", item+"/cover", nil, 200)
	call("GET", fmt.Sprintf("/api/v1/trips/%d/activities/%d/cover", b["trip"], act.ID), nil, 404)
	input["place_ids"] = []int64{b["place"]}
	input["name"] = "New crag"
	call("PUT", item, input, 400)
	check := func(name string, links int) {
		t.Helper()
		var view struct{ Activities []store.TripActivity }
		if json.Unmarshal(call("GET", base+"/overview", nil, 200), &view) != nil || len(view.Activities) != 1 || view.Activities[0].Name != name || len(view.Activities[0].PlaceIDs) != links {
			t.Fatalf("unexpected overview %+v", view)
		}
	}
	check("Crag", 1)
	input["place_ids"] = []int64{}
	input["metadata"] = map[string]string{"grade": "5c"}
	call("PUT", item, input, 400)
	delete(input, "metadata")
	input["notes"] = "French grade: 5c"
	input["category"] = "task"
	if err := json.Unmarshal(call("PUT", item, input, 200), &act); err != nil || act.Category != "task" || act.Notes != input["notes"] {
		t.Fatal("notes lost on category change")
	}
	input["icon"] = "invalid"
	call("PUT", item, input, 400)
	for _, icon := range []string{"car", "none", ""} {
		input["icon"] = icon
		call("PUT", item, input, 200)
		var view struct{ Activities []store.TripActivity }
		if json.Unmarshal(call("GET", base+"/overview", nil, 200), &view) != nil || len(view.Activities) != 1 || view.Activities[0].Icon != icon {
			t.Fatalf("icon %q did not round trip", icon)
		}
	}
	check("New crag", 0)
	call("GET", item+"/cover", nil, 200)
	input["cover"] = ""
	input["place_ids"] = []int64{a["place"]}
	call("PUT", item, input, 200)
	if _, err := h.st.DB.Exec("DELETE FROM places WHERE id=?", a["place"]); err != nil {
		t.Fatal(err)
	}
	check("New crag", 0)
	call("GET", item+"/cover", nil, 404)
	call("DELETE", item, nil, 204)
	if stringList := call("GET", path, nil, 200); len(stringList) > 3 {
		t.Fatal(string(stringList))
	}
}
