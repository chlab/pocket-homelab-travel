package server

import (
	"database/sql"
	"errors"
	"net/http"
	"net/url"
	"slices"
	"strings"

	"github.com/abjelosevic88/pocket-homelab-travel/internal/store"
)

var activityCategories = []string{
	"camping", "canoeing", "climbing", "culture", "cycling", "events",
	"excursions", "food", "hiking", "kayaking", "other", "swimming", "task",
}

var activityIcons = []string{
	"", "none", "boot", "climber", "canoe", "kayak", "bike", "tent", "swimmer",
	"utensils", "ticket", "landmark", "compass", "clipboard", "car", "wrench",
	"file", "backpack", "coffee", "ferry", "plane", "train", "mountain", "route", "pin",
}

func validateActivity(a *store.TripActivity, cover []byte) string {
	if !slices.Contains(activityIcons, a.Icon) {
		return "Choose a supported activity icon"
	}
	a.Name = strings.TrimSpace(a.Name)
	a.Region = strings.TrimSpace(a.Region)
	if !slices.Contains(activityCategories, a.Category) || a.Name == "" || len([]rune(a.Name)) > 160 {
		return "Choose a category and enter a name of up to 160 characters"
	}
	if a.MinDays < 0 || a.MaxDays < 0 || a.MaxDays != 0 && a.MaxDays < a.MinDays || a.MinDays == 0 && a.MaxDays > 0 {
		return "Check the duration range"
	}
	if a.MaxDays == 0 && a.MinDays > 0 {
		a.MaxDays = a.MinDays
	}
	if !validDate(a.Verified) {
		return "Invalid verification date"
	}
	if !slices.Contains([]string{"", "easy", "moderate", "hard", "expert"}, a.Difficulty) || !slices.Contains([]string{"", "none", "recommended", "required"}, a.Booking) {
		return "Invalid difficulty or booking requirement"
	}
	seen := map[int]bool{}
	for _, m := range a.BestMonths {
		if m < 1 || m > 12 || seen[m] {
			return "Choose unique months between 1 and 12"
		}
		seen[m] = true
	}
	for _, link := range a.Links {
		u, err := url.Parse(link)
		if err != nil || u.Hostname() == "" || (u.Scheme != "http" && u.Scheme != "https") {
			return "Use full http or https links"
		}
	}

	if len(cover) > 0 {
		mime := http.DetectContentType(cover)
		if len(cover) > 5<<20 || !slices.Contains([]string{"image/jpeg", "image/png", "image/webp"}, mime) {
			return "Choose a JPEG, PNG or WebP up to 5 MiB"
		}
	}

	if a.PlaceIDs == nil {
		a.PlaceIDs = []int64{}
	}
	if a.BestMonths == nil {
		a.BestMonths = []int{}
	}
	if a.Links == nil {
		a.Links = []string{}
	}
	return ""
}

func (s *Server) handleActivities(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	trip := tripFrom(ctx).trip.ID
	if r.Method == "GET" {
		list, err := s.store.Activities(ctx, trip)
		if err != nil {
			s.fail(w, err, "list activities")
			return
		}
		writeJSON(w, 200, list)
		return
	}
	if !s.canEdit(w, r) {
		return
	}
	id := idParam(r, "id")
	if r.Method != "POST" && id <= 0 {
		writeErr(w, 400, "Invalid activity ID")
		return
	}
	if r.Method == "DELETE" {
		if err := s.store.DeleteActivity(ctx, trip, id); err != nil {
			s.fail(w, err, "delete activity")
			return
		}
		s.store.TouchTrip(ctx, trip)
		w.WriteHeader(204)
		return
	}
	var in struct {
		store.TripActivity
		Cover []byte `json:"cover"`
	}
	if keys, err := decodeKeys(r, &in); keys["metadata"] {
		writeErr(w, 400, "Activity details now belong in notes. Reload before editing.")
		return
	} else if err != nil {
		writeErr(w, 400, "Invalid activity")
		return
	}
	in.ID = id
	if !validWindow(&in.TripActivity, tripFrom(ctx).trip) {
		writeErr(w, 400, "The preferred window must fit the duration and trip dates")
		return
	}
	if msg := validateActivity(&in.TripActivity, in.Cover); msg != "" {
		writeErr(w, 400, msg)
		return
	}
	if err := s.store.SaveActivity(ctx, trip, &in.TripActivity, in.Cover); err != nil {
		if errors.Is(err, store.ErrActivityPlace) {
			writeErr(w, 400, err.Error())
			return
		}
		s.fail(w, err, "save activity")
		return
	}
	s.store.TouchTrip(ctx, trip)
	status := 200
	if id == 0 {
		status = 201
	}
	writeJSON(w, status, in.TripActivity)
}

func (s *Server) handleActivityCover(w http.ResponseWriter, r *http.Request) {
	data, err := s.store.ActivityCover(r.Context(), tripFrom(r.Context()).trip.ID, idParam(r, "id"))
	if errors.Is(err, sql.ErrNoRows) {
		writeErr(w, 404, "No cover")
		return
	}
	if err != nil {
		s.fail(w, err, "read cover")
		return
	}
	w.Header().Set("Content-Type", http.DetectContentType(data))
	w.Header().Set("Cache-Control", "private, no-cache")
	w.Write(data)
}
