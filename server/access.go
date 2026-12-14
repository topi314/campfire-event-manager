package server

import (
	"context"
	"log/slog"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/topi314/campfire-event-manager/server/auth"
	"github.com/topi314/campfire-event-manager/server/database"
	"github.com/topi314/campfire-event-manager/server/database/dbsqlc"
)

// trustSessionAdmin lets the stored session admin flag grant admin. Only dev
// builds set it, so dev-login can sign in as an admin; everywhere else admins
// come from the config alone and changes there apply without a new login.
var trustSessionAdmin bool

var discordIDPattern = regexp.MustCompile(`^[0-9]{15,22}$`)

const maxAccessNoteLen = 200

func (s *Server) isConfigAdmin(userID string) bool {
	return userID != "" && slices.Contains(s.cfg.DiscordAuth.Admins, userID)
}

func (s *Server) isAdmin(session auth.SessionWithUser) bool {
	return s.isConfigAdmin(session.DiscordUser.ID) || (trustSessionAdmin && session.Session.Admin)
}

func (s *Server) requireAdmin(next handlerFunc) http.HandlerFunc {
	return s.requireAuth(func(w http.ResponseWriter, r *http.Request) {
		session, _ := auth.GetSession(r)
		if !s.isAdmin(session) {
			writeError(w, http.StatusForbidden, "admins only")
			return
		}
		next(w, r)
	})
}

// userAccess returns the stored access for a user; a missing row means no access.
func (s *Server) userAccess(ctx context.Context, userID string) (dbsqlc.GetUserAccessRow, error) {
	row, err := s.db.GetUserAccess(ctx, userID)
	if err != nil {
		if database.IsNotFound(database.MapError(err)) {
			return dbsqlc.GetUserAccessRow{AccessDiscordUserID: userID}, nil
		}
		return row, err
	}
	return row, nil
}

// importConfigAccess copies the deprecated whitelist and bug_hexe config lists
// into the database while the user_access table is still empty, so it runs once.
func (s *Server) importConfigAccess(ctx context.Context) error {
	cfg := s.cfg.DiscordAuth
	if len(cfg.Whitelist) == 0 && len(cfg.BugHexe) == 0 {
		return nil
	}
	defer slog.Warn("discord_auth.whitelist and discord_auth.bug_hexe are no longer used: manage them on the /admin page and remove them from the config")

	count, err := s.db.CountUserAccess(ctx)
	if err != nil {
		return err
	}
	if count > 0 {
		return nil
	}

	entries := map[string]*dbsqlc.UpsertUserAccessParams{}
	entry := func(id string) *dbsqlc.UpsertUserAccessParams {
		id = strings.TrimSpace(id)
		if id == "" {
			return nil
		}
		e, ok := entries[id]
		if !ok {
			e = &dbsqlc.UpsertUserAccessParams{AccessDiscordUserID: id, AccessNote: "Imported from config"}
			entries[id] = e
		}
		return e
	}
	for _, id := range cfg.Whitelist {
		if e := entry(id); e != nil {
			e.AccessWhitelisted = true
		}
	}
	for _, id := range cfg.BugHexe {
		if e := entry(id); e != nil {
			e.AccessBugHexe = true
		}
	}
	for _, e := range entries {
		if err = s.db.UpsertUserAccess(ctx, *e); err != nil {
			return err
		}
	}
	slog.Info("imported user access from config", slog.Int("users", len(entries)))
	return nil
}

type adminAccessUser struct {
	ID          string     `json:"id"`
	Username    string     `json:"username"`
	DisplayName string     `json:"displayName"`
	AvatarURL   string     `json:"avatarUrl"`
	Whitelisted bool       `json:"whitelisted"`
	BugHexe     bool       `json:"bugHexe"`
	Note        string     `json:"note"`
	CreatedAt   *time.Time `json:"createdAt,omitempty"`
	UpdatedAt   *time.Time `json:"updatedAt,omitempty"`
}

func (s *Server) adminListAccess(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	rows, err := s.db.ListUserAccess(ctx)
	if err != nil {
		slog.ErrorContext(ctx, "failed to list user access", slog.Any("err", err))
		writeError(w, http.StatusInternalServerError, "failed to load users")
		return
	}
	users := make([]adminAccessUser, 0, len(rows))
	for _, row := range rows {
		created := row.AccessCreatedAt.Time
		updated := row.AccessUpdatedAt.Time
		users = append(users, adminAccessUser{
			ID:          row.AccessDiscordUserID,
			Username:    row.DiscordUserUsername.String,
			DisplayName: row.DiscordUserDisplayName.String,
			AvatarURL:   row.DiscordUserAvatarUrl.String,
			Whitelisted: row.AccessWhitelisted,
			BugHexe:     row.AccessBugHexe,
			Note:        row.AccessNote,
			CreatedAt:   &created,
			UpdatedAt:   &updated,
		})
	}

	admins := make([]adminAccessUser, 0, len(s.cfg.DiscordAuth.Admins))
	for _, id := range s.cfg.DiscordAuth.Admins {
		id = strings.TrimSpace(id)
		if id == "" {
			continue
		}
		a := adminAccessUser{ID: id}
		if u, err := s.db.GetDiscordUser(ctx, id); err == nil {
			a.Username = u.DiscordUserUsername
			a.DisplayName = u.DiscordUserDisplayName
			a.AvatarURL = u.DiscordUserAvatarUrl
		}
		admins = append(admins, a)
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"users":  users,
		"admins": admins,
	})
}

func (s *Server) adminPutAccess(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	userID := strings.TrimSpace(r.PathValue("userId"))
	if !discordIDPattern.MatchString(userID) {
		writeError(w, http.StatusBadRequest, "enter a Discord user ID (digits only)")
		return
	}
	var body struct {
		Whitelisted bool   `json:"whitelisted"`
		BugHexe     bool   `json:"bugHexe"`
		Note        string `json:"note"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json: "+err.Error())
		return
	}
	note := strings.TrimSpace(body.Note)
	if len([]rune(note)) > maxAccessNoteLen {
		writeError(w, http.StatusBadRequest, "note is too long")
		return
	}
	if err := s.db.UpsertUserAccess(ctx, dbsqlc.UpsertUserAccessParams{
		AccessDiscordUserID: userID,
		AccessWhitelisted:   body.Whitelisted,
		AccessBugHexe:       body.BugHexe,
		AccessNote:          note,
	}); err != nil {
		slog.ErrorContext(ctx, "failed to save user access", slog.Any("err", err), slog.String("userId", userID))
		writeError(w, http.StatusInternalServerError, "failed to save user")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) adminDeleteAccess(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	userID := strings.TrimSpace(r.PathValue("userId"))
	n, err := s.db.DeleteUserAccess(ctx, userID)
	if err != nil {
		slog.ErrorContext(ctx, "failed to delete user access", slog.Any("err", err), slog.String("userId", userID))
		writeError(w, http.StatusInternalServerError, "failed to remove user")
		return
	}
	if n == 0 {
		writeError(w, http.StatusNotFound, "user not found")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
