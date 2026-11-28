package server

import (
	"net/http"
	"sort"
	"strings"

	"github.com/topi314/campfire-event-manager/internal/eventcategory"
	"github.com/topi314/campfire-event-manager/server/pokemon"
)

type resolvePlaceholdersBody struct {
	LiveEventName       string            `json:"liveEventName"`
	Category            string            `json:"category"`
	Language            string            `json:"language"`
	EventPokemonValues  map[string]string `json:"eventPokemonValues"`
}

type pokemonOption struct {
	Slug string `json:"slug"`
	Dex  int    `json:"dex"`
	Name string `json:"name"`
	EN   string `json:"en,omitempty"`
}

// listPokemon returns every catalog entry named in ?lang (English fallback) for
// the create-flow eventPokemon pickers. en is set only when it differs from name.
func (s *Server) listPokemon(w http.ResponseWriter, r *http.Request) {
	cat, err := pokemon.Catalog()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "pokemon catalog unavailable")
		return
	}
	lang := r.URL.Query().Get("lang")
	out := make([]pokemonOption, 0, len(cat))
	for i := range cat {
		sp := &cat[i]
		opt := pokemonOption{Slug: sp.Slug, Dex: sp.ID, Name: pokemon.LocalizedName(sp, lang)}
		if en := pokemon.LocalizedName(sp, "en"); en != opt.Name {
			opt.EN = en
		}
		out = append(out, opt)
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Dex != out[j].Dex {
			return out[i].Dex < out[j].Dex
		}
		return out[i].Slug < out[j].Slug
	})
	w.Header().Set("Cache-Control", "private, max-age=3600")
	writeJSON(w, http.StatusOK, map[string]any{"pokemon": out})
}

// resolvePlaceholders returns eventPokemon* builtin values for create-flow prefills/preview.
// Optional eventPokemonValues (manual name fills) recompute dependent ceiling/floor keys.
func (s *Server) resolvePlaceholders(w http.ResponseWriter, r *http.Request) {
	var body resolvePlaceholdersBody
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json")
		return
	}
	category := strings.TrimSpace(body.Category)
	if category == "" {
		category = eventcategory.FromName(body.LiveEventName)
	}
	values := pokemon.ResolveEventPokemon(
		body.LiveEventName,
		category,
		body.Language,
		eventcategory.All,
	)
	if len(body.EventPokemonValues) > 0 {
		for k, v := range body.EventPokemonValues {
			if !pokemon.IsEventPokemonNameKey(k) {
				continue
			}
			if strings.TrimSpace(v) == "" {
				continue
			}
			values[k] = v
		}
		pokemon.EnrichFromNameOverrides(values, body.EventPokemonValues, body.Language)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"category": category,
		"values":   values,
	})
}
