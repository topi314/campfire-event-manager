package auth

import (
	"fmt"
	"strings"
)

type Config struct {
	ClientID     string   `toml:"client_id"`
	ClientSecret string   `toml:"client_secret"`
	GuildIDs     []string `toml:"guild_ids"`
	// Admins are Discord user IDs that may open the admin page. They can always log in.
	Admins []string `toml:"admins"`
	// Deprecated: Whitelist and BugHexe are managed on the admin page. They are
	// only read once, to import into an empty database.
	Whitelist []string `toml:"whitelist"`
	BugHexe   []string `toml:"bug_hexe"`
}

func (c Config) String() string {
	return fmt.Sprintf("\n  ClientID: %s\n  ClientSecret: %s\n  GuildIDs: %s\n  Whitelist: %s\n  Admins: %s\n  BugHexe: %s",
		c.ClientID,
		strings.Repeat("*", len(c.ClientSecret)),
		strings.Join(c.GuildIDs, ", "),
		strings.Join(c.Whitelist, ", "),
		strings.Join(c.Admins, ", "),
		strings.Join(c.BugHexe, ", "),
	)
}
