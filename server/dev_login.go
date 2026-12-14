//go:build dev

package server

import (
	"log/slog"
	"net"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/topi314/campfire-event-manager/server/auth"
	"github.com/topi314/campfire-event-manager/server/database"
	"github.com/topi314/campfire-event-manager/server/database/dbsqlc"
)

// Dev-only login bypass, compiled only with `-tags dev`.
//
//	GET /auth/dev-login?user=2&admin=1&rd=/create
//
// Creates (or reuses) a fake Discord user "Dev User <n>" with a snowflake-shaped
// id 9000000000000000<n> and signs in as them without OAuth. Only answers
// requests from a loopback address.

var devUserNum = regexp.MustCompile(`^[1-9]$`)

// Dev login's admin=1 flag is stored on the session; let it count as admin.
func init() { trustSessionAdmin = true }

func (s *Server) registerDevRoutes(mux *http.ServeMux) {
	slog.Warn("dev login enabled: GET /auth/dev-login signs in as a fake user (loopback only)")
	mux.HandleFunc("GET /auth/dev-login", s.devLogin)
}

func (s *Server) devLogin(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	if !isLoopbackRequest(r) {
		http.Error(w, "dev login is only available from localhost", http.StatusForbidden)
		return
	}

	q := r.URL.Query()
	n := q.Get("user")
	if n == "" {
		n = "1"
	}
	if !devUserNum.MatchString(n) {
		http.Error(w, "user must be 1-9", http.StatusBadRequest)
		return
	}
	userID := "90000000000000000" + n
	now := time.Now()
	expiration := now.AddDate(0, 0, 7)
	sessionID := auth.RandomStr(32)

	if err := s.db.UpsertDiscordUser(ctx, dbsqlc.UpsertDiscordUserParams{
		DiscordUserID:          userID,
		DiscordUserUsername:    "dev-user-" + n,
		DiscordUserDisplayName: "Dev User " + n,
		DiscordUserAvatarUrl:   "https://cdn.discordapp.com/embed/avatars/0.png",
	}); err != nil {
		slog.ErrorContext(ctx, "dev login: failed to upsert user", slog.Any("error", err))
		http.Error(w, "failed to create dev user", http.StatusInternalServerError)
		return
	}
	if err := s.db.CreateSession(ctx, dbsqlc.CreateSessionParams{
		SessionID:        sessionID,
		SessionCreatedAt: database.Ts(now),
		SessionExpiresAt: database.Ts(expiration),
		SessionUserID:    userID,
		SessionAdmin:     q.Get("admin") == "1",
	}); err != nil {
		slog.ErrorContext(ctx, "dev login: failed to create session", slog.Any("error", err))
		http.Error(w, "failed to create dev session", http.StatusInternalServerError)
		return
	}

	addSessionCookie(w, sessionID, expiration)
	http.Redirect(w, r, s.resolveAppRedirect(q.Get("rd")), http.StatusFound)
}

// isLoopbackRequest is true when the TCP peer is loopback and no proxy header
// claims a non-loopback client (the Nuxt dev proxy runs on localhost).
func isLoopbackRequest(r *http.Request) bool {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return false
	}
	if ip := net.ParseIP(host); ip == nil || !ip.IsLoopback() {
		return false
	}
	if fwd := r.Header.Get("X-Forwarded-For"); fwd != "" {
		for _, part := range strings.Split(fwd, ",") {
			if ip := net.ParseIP(strings.TrimSpace(part)); ip == nil || !ip.IsLoopback() {
				return false
			}
		}
	}
	return true
}
