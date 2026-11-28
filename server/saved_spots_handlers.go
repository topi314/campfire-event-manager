package server

import (
	"math"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/topi314/campfire-event-manager/server/auth"
	"github.com/topi314/campfire-event-manager/server/database"
	"github.com/topi314/campfire-event-manager/server/database/dbsqlc"
)

const (
	maxSavedSpotsPerUser  = 50
	maxSavedSpotNameLen   = 80
	maxSavedSpotAddrLen   = 300
	maxSavedSpotJitterMtr = 10000
)

type savedSpotBody struct {
	Name                 string   `json:"name"`
	Latitude             *float64 `json:"latitude"`
	Longitude            *float64 `json:"longitude"`
	Address              string   `json:"address"`
	LocationJitterMeters int      `json:"locationJitterMeters"`
}

// validate trims the body in place and returns a user-facing error message, or "" when it is valid.
func (b *savedSpotBody) validate() string {
	b.Name = strings.TrimSpace(b.Name)
	b.Address = strings.TrimSpace(b.Address)
	switch {
	case b.Name == "":
		return "name is required"
	case utf8.RuneCountInString(b.Name) > maxSavedSpotNameLen:
		return "name is too long"
	case utf8.RuneCountInString(b.Address) > maxSavedSpotAddrLen:
		return "address is too long"
	case b.Latitude == nil || b.Longitude == nil:
		return "pick a location on the map"
	case math.IsNaN(*b.Latitude) || *b.Latitude < -90 || *b.Latitude > 90:
		return "invalid latitude"
	case math.IsNaN(*b.Longitude) || *b.Longitude < -180 || *b.Longitude > 180:
		return "invalid longitude"
	case b.LocationJitterMeters < 0 || b.LocationJitterMeters > maxSavedSpotJitterMtr:
		return "invalid radius"
	}
	return ""
}

func savedSpotFrom(row dbsqlc.SavedSpot) SavedSpot {
	return SavedSpot{
		ID:                   row.SpotID,
		Name:                 row.SpotName,
		Latitude:             row.SpotLatitude,
		Longitude:            row.SpotLongitude,
		Address:              row.SpotAddress,
		LocationJitterMeters: int(row.SpotLocationJitterMeters),
		CreatedAt:            timeFrom(row.SpotCreatedAt),
		UpdatedAt:            timeFrom(row.SpotUpdatedAt),
	}
}

func (s *Server) listSavedSpots(w http.ResponseWriter, r *http.Request) {
	session, _ := auth.GetSession(r)
	rows, err := s.db.ListSavedSpots(r.Context(), session.Session.UserID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list spots")
		return
	}
	spots := make([]SavedSpot, 0, len(rows))
	for _, row := range rows {
		spots = append(spots, savedSpotFrom(row))
	}
	writeJSON(w, http.StatusOK, spots)
}

func (s *Server) createSavedSpot(w http.ResponseWriter, r *http.Request) {
	session, _ := auth.GetSession(r)
	var body savedSpotBody
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json")
		return
	}
	if msg := body.validate(); msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	count, err := s.db.CountSavedSpots(r.Context(), session.Session.UserID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to save spot")
		return
	}
	if count >= maxSavedSpotsPerUser {
		writeError(w, http.StatusBadRequest, "you can save at most "+strconv.Itoa(maxSavedSpotsPerUser)+" spots")
		return
	}
	row, err := s.db.CreateSavedSpot(r.Context(), dbsqlc.CreateSavedSpotParams{
		SpotDiscordUserID:        session.Session.UserID,
		SpotName:                 body.Name,
		SpotLatitude:             *body.Latitude,
		SpotLongitude:            *body.Longitude,
		SpotAddress:              body.Address,
		SpotLocationJitterMeters: int32(body.LocationJitterMeters),
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to save spot")
		return
	}
	writeJSON(w, http.StatusCreated, savedSpotFrom(row))
}

func (s *Server) updateSavedSpot(w http.ResponseWriter, r *http.Request) {
	session, _ := auth.GetSession(r)
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid id")
		return
	}
	var body savedSpotBody
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json")
		return
	}
	if msg := body.validate(); msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	row, err := s.db.UpdateSavedSpot(r.Context(), dbsqlc.UpdateSavedSpotParams{
		SpotName:                 body.Name,
		SpotLatitude:             *body.Latitude,
		SpotLongitude:            *body.Longitude,
		SpotAddress:              body.Address,
		SpotLocationJitterMeters: int32(body.LocationJitterMeters),
		SpotID:                   id,
		SpotDiscordUserID:        session.Session.UserID,
	})
	if err != nil {
		if database.IsNotFound(err) {
			writeError(w, http.StatusNotFound, "spot not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to update spot")
		return
	}
	writeJSON(w, http.StatusOK, savedSpotFrom(row))
}

func (s *Server) deleteSavedSpot(w http.ResponseWriter, r *http.Request) {
	session, _ := auth.GetSession(r)
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid id")
		return
	}
	n, err := s.db.DeleteSavedSpot(r.Context(), dbsqlc.DeleteSavedSpotParams{
		SpotID:            id,
		SpotDiscordUserID: session.Session.UserID,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to delete spot")
		return
	}
	if n == 0 {
		writeError(w, http.StatusNotFound, "spot not found")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
