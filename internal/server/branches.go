package server

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/abjelosevic88/pocket-homelab-travel/internal/store"
)

func validWindow(a *store.TripActivity, t *store.Trip) bool {
	if a.From == "" && a.To == "" && a.Days == 0 {
		return true
	}
	start, err := time.Parse(time.DateOnly, a.From)
	return err == nil && validDate(a.To) && a.From >= t.StartDate && a.To <= t.EndDate && a.Days > 0 && a.Days <= 366 && start.AddDate(0, 0, a.Days-1).Format(time.DateOnly) <= a.To
}

func (s *Server) handleBranches(w http.ResponseWriter, r *http.Request) {
	if !s.canEdit(w, r) {
		return
	}
	ctx := r.Context()
	t := tripFrom(ctx).trip
	var b store.Branch
	remove := r.Method == "DELETE"
	if remove {
		b.Revision, _ = strconv.Atoi(r.URL.Query().Get("revision"))
	} else if decode(r, &b) != nil || strings.TrimSpace(b.Name) == "" || !validDate(b.Start) || !validDate(b.End) || b.Start < t.StartDate || b.End > t.EndDate || b.Start > b.End {
		writeErr(w, 400, "Enter a name and dates within this trip")
		return
	}
	b.ID = idParam(r, "id")
	if r.Method != "POST" && b.ID <= 0 {
		writeErr(w, 400, "Invalid alternative")
		return
	}
	err := s.store.ChangeBranch(ctx, t.ID, b, remove)
	if errors.Is(err, store.ErrConflict) {
		writeErr(w, 409, "Reload if changed. Keep all planned dates within this alternative and remove visits before deleting it.")
		return
	}
	if err != nil {
		s.fail(w, err, "save alternative")
		return
	}
	s.store.TouchTrip(ctx, t.ID)
	rows, err := s.store.Branches(ctx, t.ID)
	if err != nil {
		s.fail(w, err, "list alternatives")
		return
	}
	writeJSON(w, 200, rows)
}
