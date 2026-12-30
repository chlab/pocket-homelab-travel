package server

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/abjelosevic88/pocket-homelab-travel/internal/store"
)

func (s *Server) handlePlans(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	t := tripFrom(ctx).trip
	status := 200
	if r.Method != "GET" {
		if !s.canEdit(w, r) {
			return
		}
		var p store.Plan
		remove := r.Method == "DELETE"
		if remove {
			p.Version, _ = strconv.Atoi(r.URL.Query().Get("version"))
		} else if decode(r, &p) != nil {
			writeErr(w, 400, "Invalid plan")
			return
		}
		p.ID = idParam(r, "id")
		if r.Method == "POST" {
			status = 201
		} else if p.ID <= 0 {
			writeErr(w, 400, "Invalid ID")
			return
		}
		err := s.store.ChangePlan(ctx, t, &p, remove, r.URL.Query().Get("confirm") == "true")
		switch {
		case errors.Is(err, store.ErrInvalidPlan):
			writeErr(w, 400, err.Error())
			return
		case errors.Is(err, store.ErrBooked):
			writeErr(w, 409, err.Error())
			return
		case errors.Is(err, store.ErrConflict):
			writeErr(w, 409, "Plan changed. Reload and try again.")
			return
		case err != nil:
			s.fail(w, err, "save plan")
			return
		}
		s.store.TouchTrip(ctx, t.ID)
	}
	plans, err := s.store.Plans(ctx, t.ID)
	if err != nil {
		s.fail(w, err, "list plans")
		return
	}
	writeJSON(w, status, plans)
}
