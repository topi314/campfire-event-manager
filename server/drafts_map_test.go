package server

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/topi314/campfire-event-manager/internal/eventcategory"
	"github.com/topi314/campfire-event-manager/server/placeholders"
)

// A saved draft keeps its eventPokemon override through store → list → post,
// and the posted text renders that Pokémon (not the live event's default).
func TestDraftRoundTripKeepsEventPokemonPlaceholder(t *testing.T) {
	saved := json.RawMessage(`{
		"clubId": "club-1",
		"name": "{{eventPokemon}} meetup",
		"details": "Catch {{eventPokemon}} (raid CP {{eventPokemonCeilingRaid}})",
		"liveEventName": "GO Fest Special",
		"category": "GO Fest",
		"language": "en",
		"placeholderValues": {"eventPokemon": "Gogoat"}
	}`)

	item := draftFrom(1, "club-1", "user-1", saved,
		pgtype.Timestamp{}, pgtype.Timestamp{},
		pgtype.Text{}, pgtype.Text{}, pgtype.Text{}, pgtype.Text{})
	wire, err := json.Marshal(item)
	if err != nil {
		t.Fatal(err)
	}

	var loaded struct {
		Payload struct {
			Name              string            `json:"name"`
			Details           string            `json:"details"`
			LiveEventName     string            `json:"liveEventName"`
			Category          string            `json:"category"`
			Language          string            `json:"language"`
			PlaceholderValues map[string]string `json:"placeholderValues"`
		} `json:"payload"`
	}
	if err := json.Unmarshal(wire, &loaded); err != nil {
		t.Fatal(err)
	}
	p := loaded.Payload
	if got := p.PlaceholderValues["eventPokemon"]; got != "Gogoat" {
		t.Fatalf("placeholderValues after load = %v", p.PlaceholderValues)
	}
	if p.Name != "{{eventPokemon}} meetup" {
		t.Fatalf("draft name should keep its token, got %q", p.Name)
	}

	out := placeholders.ResolveAndApply(placeholders.TextFields{
		Name:    p.Name,
		Details: p.Details,
	}, placeholders.Context{
		LiveEventName:    p.LiveEventName,
		Category:         p.Category,
		Language:         p.Language,
		TimeZone:         "UTC",
		CategoryPatterns: eventcategory.All,
	}, p.PlaceholderValues)
	if out.Name != "Gogoat meetup" {
		t.Fatalf("rendered name = %q", out.Name)
	}
	if !strings.HasPrefix(out.Details, "Catch Gogoat (raid CP 1598)") {
		t.Fatalf("rendered details = %q", out.Details)
	}
}
