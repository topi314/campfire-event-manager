package server

import (
	"io"
	"net/http"
	"path"
	"strconv"
	"strings"

	"github.com/topi314/campfire-event-manager/server/auth"
	"github.com/topi314/campfire-event-manager/server/database"
	"github.com/topi314/campfire-event-manager/server/database/dbsqlc"
)

const maxCoverBytes = 8 << 20

func (s *Server) uploadCover(w http.ResponseWriter, r *http.Request) {
	session, ok := auth.GetSession(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "not authenticated")
		return
	}

	const maxMem = 9 << 20
	if err := r.ParseMultipartForm(maxMem); err != nil {
		writeError(w, http.StatusBadRequest, "expected multipart form with file: "+err.Error())
		return
	}
	file, hdr, err := r.FormFile("file")
	if err != nil {
		writeError(w, http.StatusBadRequest, "missing file field")
		return
	}
	defer file.Close()

	data, err := io.ReadAll(io.LimitReader(file, maxCoverBytes+1))
	if err != nil {
		writeError(w, http.StatusBadRequest, "failed to read file")
		return
	}
	if len(data) == 0 {
		writeError(w, http.StatusBadRequest, "empty file")
		return
	}
	if len(data) > maxCoverBytes {
		writeError(w, http.StatusBadRequest, "file too large (max 8MB)")
		return
	}

	contentType := hdr.Header.Get("Content-Type")
	if contentType == "" || contentType == "application/octet-stream" {
		contentType = http.DetectContentType(data)
	}
	if !strings.HasPrefix(contentType, "image/") {
		writeError(w, http.StatusBadRequest, "file must be an image")
		return
	}

	filename := path.Base(strings.TrimSpace(hdr.Filename))
	if filename == "" || filename == "." || filename == "/" {
		filename = "cover.jpg"
	}

	img, err := s.db.InsertCoverImage(r.Context(), dbsqlc.InsertCoverImageParams{
		CoverDiscordUserID: session.Session.UserID,
		CoverFilename:      filename,
		CoverContentType:   contentType,
		CoverData:          data,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to store cover image")
		return
	}

	writeJSON(w, http.StatusCreated, map[string]any{
		"id":          img.CoverID,
		"url":         coverAPIPath(img.CoverID),
		"contentType": img.CoverContentType,
		"filename":    img.CoverFilename,
	})
}

func (s *Server) getCover(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(strings.TrimSpace(r.PathValue("id")), 10, 64)
	if err != nil || id <= 0 {
		writeError(w, http.StatusBadRequest, "invalid cover id")
		return
	}
	width := snapCoverWidth(r.URL.Query().Get("w"))

	// Cover ids are never reused and their bytes never change, so the id (+ width) is a strong ETag.
	etag := `"cover-` + strconv.FormatInt(id, 10) + "-" + strconv.Itoa(width) + `"`
	w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
	w.Header().Set("ETag", etag)
	if match := r.Header.Get("If-None-Match"); match != "" && strings.Contains(match, etag) {
		w.WriteHeader(http.StatusNotModified)
		return
	}

	key := coverCacheKey{id: id, w: width}
	if entry, ok := s.covers.get(key); ok {
		writeCoverBytes(w, entry.contentType, entry.data)
		return
	}

	img, err := s.db.GetCoverImage(r.Context(), id)
	if err != nil {
		w.Header().Del("Cache-Control")
		w.Header().Del("ETag")
		if database.IsNotFound(err) {
			writeError(w, http.StatusNotFound, "cover not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to load cover image")
		return
	}

	contentType, data := img.CoverContentType, img.CoverData
	if width > 0 {
		if thumb, ok := makeCoverThumb(data, width); ok {
			contentType, data = "image/jpeg", thumb
		}
	}
	s.covers.put(key, contentType, data)
	writeCoverBytes(w, contentType, data)
}

func writeCoverBytes(w http.ResponseWriter, contentType string, data []byte) {
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (s *Server) deleteCover(w http.ResponseWriter, r *http.Request) {
	session, ok := auth.GetSession(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "not authenticated")
		return
	}
	id, err := strconv.ParseInt(strings.TrimSpace(r.PathValue("id")), 10, 64)
	if err != nil || id <= 0 {
		writeError(w, http.StatusBadRequest, "invalid cover id")
		return
	}
	n, err := s.db.DeleteCoverImage(r.Context(), dbsqlc.DeleteCoverImageParams{
		CoverID:            id,
		CoverDiscordUserID: session.Session.UserID,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to delete cover image")
		return
	}
	if n == 0 {
		writeError(w, http.StatusNotFound, "cover not found")
		return
	}
	s.covers.deleteCover(id)
	w.WriteHeader(http.StatusNoContent)
}

func coverAPIPath(id int64) string {
	return "/api/covers/" + strconv.FormatInt(id, 10)
}

func parseCoverImageID(raw string) (int64, bool) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return 0, false
	}
	const marker = "/api/covers/"
	i := strings.Index(raw, marker)
	if i < 0 {
		return 0, false
	}
	rest := raw[i+len(marker):]
	if j := strings.IndexAny(rest, "?#/"); j >= 0 {
		rest = rest[:j]
	}
	id, err := strconv.ParseInt(rest, 10, 64)
	if err != nil || id <= 0 {
		return 0, false
	}
	return id, true
}
