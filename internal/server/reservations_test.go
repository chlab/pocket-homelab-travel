package server

import (
	"fmt"
	"github.com/abjelosevic88/pocket-homelab-travel/internal/store"
	"testing"
	"time"
)

func TestReservationTimeZones(t *testing.T) {
	loc, _ := time.LoadLocation("America/Edmonton")
	swiss, _ := time.LoadLocation("Europe/Zurich")
	for d, want := range map[string]string{"2021-03-10T08:00": "16:00", "2021-03-17T08:00": "15:00", "2021-04-03T08:00": "16:00"} {
		stamp, err := sourceInstant(d, loc)
		instant, e := time.Parse(time.RFC3339, stamp)
		if err != nil || e != nil || instant.In(swiss).Format("15:04") != want {
			t.Fatal(d, stamp, err)
		}
	}
	for _, d := range []string{"2021-03-14T02:15", "2021-11-07T01:30"} {
		if _, err := sourceInstant(d, loc); err == nil {
			t.Fatal("accepted clock transition", d)
		}
	}
}
func TestReservationChain(t *testing.T) {
	h := newIsoHarness(t)
	a := h.seedTrip(h.ownerTok, "Test", "trail")
	path := fmt.Sprintf("/api/v1/trips/%d/reservations", a["trip"])
	v := store.Reservations{}
	for i := int64(1); i <= 4; i++ {
		r := store.Reservation{ID: i, Title: "Camp", Timezone: "America/Edmonton", Opens: "2021-01-15T08:00", Target: fmt.Sprintf("2021-07-0%d", i), Status: "watching"}
		if i > 1 {
			r.Dependencies = []int64{i - 1}
		}
		v.Items = append(v.Items, r)
	}
	if code, _ := h.do(h.memberTok, "PUT", path, v); code < 400 {
		t.Fatal("permission")
	}
	if code, data := h.do(h.ownerTok, "PUT", path, v); code != 200 {
		t.Fatal(code, string(data))
	}
	if code, _ := h.do(h.ownerTok, "PUT", path, v); code != 409 {
		t.Fatal("lost update")
	}
	v.Version = 1
	v.Items[0].Dependencies = []int64{4}
	if code, _ := h.do(h.ownerTok, "PUT", path, v); code != 400 {
		t.Fatal("cycle")
	}
	saved, err := h.st.Reservations(t.Context(), a["trip"])
	if err != nil || len(saved.Items) != 4 || saved.Items[0].OpensUTC != "2021-01-15T15:00:00Z" {
		t.Fatal(err, saved)
	}
}
