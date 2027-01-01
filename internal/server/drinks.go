package server

import (
	"github.com/abjelosevic88/pocket-homelab-travel/internal/store"
	"net/http"
	"strings"
)

func (s *Server) handleDrinks(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	trackers, err := s.store.DrinkTrackers(ctx, tripFrom(ctx).trip.ID)
	if err != nil {
		s.fail(w, err, "list drinks")
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	writeJSON(w, 200, trackers)
}

func (s *Server) handleNewTracker(w http.ResponseWriter, r *http.Request) {
	if !s.canEdit(w, r) {
		return
	}
	var in struct {
		Name string `json:"name"`
	}
	if decode(r, &in) != nil || strings.TrimSpace(in.Name) == "" || len([]rune(in.Name)) > 60 {
		writeErr(w, 400, "Enter a name up to 60 characters")
		return
	}
	ctx := r.Context()
	id, err := s.store.NewDrinkTracker(ctx, tripFrom(ctx).trip.ID, strings.TrimSpace(in.Name))
	if err != nil {
		s.fail(w, err, "create tracker")
		return
	}
	writeJSON(w, 201, map[string]int64{"id": id})
}

func (s *Server) handleDrink(w http.ResponseWriter, r *http.Request) {
	if !s.canEdit(w, r) {
		return
	}
	ctx := r.Context()
	trip := tripFrom(ctx).trip.ID
	if r.Method == http.MethodDelete {
		if err := s.store.DeleteDrink(ctx, trip, idParam(r, "id")); err != nil {
			s.fail(w, err, "delete drink")
			return
		}
		w.WriteHeader(204)
		return
	}
	var d store.Drink
	if decode(r, &d) != nil || d.Date == "" || !validDate(d.Date) || d.ML <= 0 || d.ML > 10000 || d.ABV <= 0 || d.ABV > 100 || strings.TrimSpace(d.Label) == "" || len([]rune(d.Label)) > 80 {
		writeErr(w, 400, "Check the date, name, volume and alcohol percentage")
		return
	}
	d.Label = strings.TrimSpace(d.Label)
	status := 201
	if r.Method == http.MethodPut {
		d.ID = idParam(r, "id")
		status = 200
	}
	if err := s.store.SaveDrink(ctx, trip, &d, r.Method == http.MethodPost); err != nil {
		s.fail(w, err, "save drink")
		return
	}
	writeJSON(w, status, d)
}
