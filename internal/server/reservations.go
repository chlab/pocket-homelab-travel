package server

import (
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"
	_ "time/tzdata"

	"github.com/abjelosevic88/pocket-homelab-travel/internal/store"
)

func sourceInstant(src string, loc *time.Location) (string, error) {
	if src == "" {
		return "", nil
	}
	const layout = "2006-01-02T15:04"
	t, err := time.ParseInLocation(layout, src, loc)
	if err != nil || t.Format(layout) != src {
		return "", errors.New("invalid local time or daylight-saving gap")
	}
	for _, delta := range []time.Duration{time.Hour, -time.Hour, 30 * time.Minute, -30 * time.Minute} {
		if t.Add(delta).Format(layout) == src {
			return "", errors.New("ambiguous clock change. Enter the UTC time instead")
		}
	}
	return t.UTC().Format(time.RFC3339), nil
}
func validateReservations(v *store.Reservations, activities []store.TripActivity) error {
	edges := map[int64][]int64{}
	if v.Items == nil {
		return errors.New("missing reservation list")
	}
	for i := range v.Items {
		x := &v.Items[i]
		_, exists := edges[x.ID]
		if x.ID <= 0 || exists || strings.TrimSpace(x.Title) == "" || !slices.Contains([]string{"watching", "ready", "waitlist", "booked", "cancelled"}, x.Status) {
			return errors.New("invalid reservation name, status or ID")
		}
		if x.ActivityID != 0 && !slices.ContainsFunc(activities, func(a store.TripActivity) bool { return a.ID == x.ActivityID }) {
			return errors.New("choose an activity from this trip")
		}
		if x.URL != "" {
			u, err := url.Parse(x.URL)
			if err != nil || u.Hostname() == "" || (u.Scheme != "http" && u.Scheme != "https") {
				return errors.New("use an http or https booking link")
			}
		}
		loc, err := time.LoadLocation(x.Timezone)
		if err != nil || x.Timezone == "" || x.Timezone == "Local" {
			return errors.New("choose an IANA time zone")
		}
		if x.OpensUTC, err = sourceInstant(x.Opens, loc); err != nil {
			return err
		}
		if x.CancelUTC, err = sourceInstant(x.CancelBy, loc); err != nil {
			return err
		}
		if !validDate(x.Target) {
			return errors.New("invalid target date")
		}
		if x.Alternatives == nil {
			x.Alternatives = []string{}
		}
		if x.Dependencies == nil {
			x.Dependencies = []int64{}
		}
		for _, d := range x.Alternatives {
			if d == "" || !validDate(d) {
				return fmt.Errorf("invalid alternate date %q", d)
			}
		}
		edges[x.ID] = x.Dependencies
	}
	state := map[int64]int{}
	var visit func(int64) bool
	visit = func(id int64) bool {
		children, ok := edges[id]
		if !ok || state[id] == 1 {
			return false
		}
		if state[id] == 2 {
			return true
		}
		state[id] = 1
		for _, child := range children {
			if !visit(child) {
				return false
			}
		}
		state[id] = 2
		return true
	}
	for id := range edges {
		if !visit(id) {
			return errors.New("missing dependency or circular reservation chain")
		}
	}
	return nil
}
func (s *Server) handleReservations(w http.ResponseWriter, r *http.Request) {
	if !s.canEdit(w, r) {
		return
	}
	ctx := r.Context()
	t := tripFrom(ctx).trip
	var v store.Reservations
	if decode(r, &v) != nil {
		writeErr(w, 400, "Invalid reservation list")
		return
	}
	activities, err := s.store.Activities(ctx, t.ID)
	if err != nil {
		s.fail(w, err, "activities")
		return
	}
	if err = validateReservations(&v, activities); err != nil {
		writeErr(w, 400, err.Error())
		return
	}
	err = s.store.SaveReservations(ctx, t.ID, v)
	if errors.Is(err, store.ErrConflict) {
		writeErr(w, 409, "Reservations changed. Reload before editing.")
		return
	}
	if err != nil {
		s.fail(w, err, "reservations")
		return
	}
	s.store.TouchTrip(ctx, t.ID)
	v.Version++
	writeJSON(w, 200, v)
}
