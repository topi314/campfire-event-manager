package campfire

import (
	"context"
	"strings"
)

// GamePGO is the only game this app manages meetups for.
const GamePGO = "PGO"

type Badge struct {
	BadgeType string `json:"badgeType"`
	Alias     string `json:"alias"`
}

type Me struct {
	ID          string  `json:"id"`
	Username    string  `json:"username"`
	DisplayName string  `json:"displayName"`
	AvatarURL   string  `json:"avatarUrl"`
	Badges      []Badge `json:"badges"`
}

// CommunityAmbassadorBadgeAlias is the badge alias Campfire gives Pokémon GO Community Ambassadors.
const CommunityAmbassadorBadgeAlias = "PGO_COMMUNITY_AMBASSADOR"

// IsCommunityAmbassador reports whether the user has the Pokémon GO Community Ambassador badge.
func (m *Me) IsCommunityAmbassador() bool {
	if m == nil {
		return false
	}
	for _, b := range m.Badges {
		if b.Alias == CommunityAmbassadorBadgeAlias {
			return true
		}
	}
	return false
}

type meResp struct {
	Me *Me `json:"me"`
}

func (c *Client) Me(ctx context.Context, token string) (*Me, error) {
	var resp meResp
	if err := c.Do(ctx, token, queryMe, nil, &resp); err != nil {
		return nil, err
	}
	return resp.Me, nil
}

type Club struct {
	ID                            string `json:"id"`
	Name                          string `json:"name"`
	Game                          string `json:"game"`
	AvatarURL                     string `json:"avatarUrl"`
	CreatedByCommunityAmbassador  bool   `json:"createdByCommunityAmbassador"`
	AmIAdmin                      bool   `json:"amIAdmin"`
	OnlyAllowAdminsToCreateEvents bool   `json:"onlyAllowAdminsToCreateEvents"`
	Members                       struct {
		TotalCount int `json:"totalCount"`
	} `json:"members"`
}

// CanCreateMeetups reports whether the current user may create meetups in this club.
func (c Club) CanCreateMeetups() bool {
	if c.OnlyAllowAdminsToCreateEvents {
		return c.AmIAdmin
	}
	return true
}

type clubsResp struct {
	Me struct {
		ID       string `json:"id"`
		MemberOf struct {
			Edges []struct {
				Node struct {
					ID                            string `json:"id"`
					Name                          string `json:"name"`
					Game                          string `json:"game"`
					AvatarURL                     string `json:"avatarUrl"`
					CreatedByCommunityAmbassador  bool   `json:"createdByCommunityAmbassador"`
					AmIAdmin                      bool   `json:"amIAdmin"`
					OnlyAllowAdminsToCreateEvents bool   `json:"onlyAllowAdminsToCreateEvents"`
					Members                       struct {
						TotalCount int `json:"totalCount"`
					} `json:"members"`
				} `json:"node"`
			} `json:"edges"`
			PageInfo struct {
				HasNextPage bool   `json:"hasNextPage"`
				EndCursor   string `json:"endCursor"`
			} `json:"pageInfo"`
		} `json:"memberOf"`
	} `json:"me"`
}

// Clubs returns PGO clubs where the current user is an admin.
// Non-admin membership is ignored for now (meetup create + preferred club).
// Discord channels are loaded separately via DiscordSettings.
func (c *Client) Clubs(ctx context.Context, token string) ([]Club, error) {
	const pageSize = 100
	out := make([]Club, 0)
	after := ""
	for {
		var resp clubsResp
		if err := c.Do(ctx, token, queryClubs, clubsVars{First: pageSize, After: after}, &resp); err != nil {
			return nil, err
		}
		for _, e := range resp.Me.MemberOf.Edges {
			n := e.Node
			if n.Game != GamePGO || !n.AmIAdmin {
				continue
			}
			out = append(out, Club{
				ID:                            n.ID,
				Name:                          n.Name,
				Game:                          n.Game,
				AvatarURL:                     n.AvatarURL,
				CreatedByCommunityAmbassador:  n.CreatedByCommunityAmbassador,
				AmIAdmin:                      n.AmIAdmin,
				OnlyAllowAdminsToCreateEvents: n.OnlyAllowAdminsToCreateEvents,
				Members:                       n.Members,
			})
		}
		if !resp.Me.MemberOf.PageInfo.HasNextPage || resp.Me.MemberOf.PageInfo.EndCursor == "" {
			break
		}
		after = resp.Me.MemberOf.PageInfo.EndCursor
	}
	return out, nil
}

type adminClubsResp struct {
	Me struct {
		MemberOf struct {
			Edges []struct {
				Node struct {
					ID       string `json:"id"`
					Game     string `json:"game"`
					AmIAdmin bool   `json:"amIAdmin"`
				} `json:"node"`
			} `json:"edges"`
			PageInfo struct {
				HasNextPage bool   `json:"hasNextPage"`
				EndCursor   string `json:"endCursor"`
			} `json:"pageInfo"`
		} `json:"memberOf"`
	} `json:"me"`
}

// AdminClubIDs returns PGO club IDs where the current user is an admin.
// Unlike Clubs, this skips Discord guild/channel payloads (used for draft auth).
func (c *Client) AdminClubIDs(ctx context.Context, token string) ([]string, error) {
	const pageSize = 100
	out := make([]string, 0)
	seen := make(map[string]struct{})
	after := ""
	for {
		var resp adminClubsResp
		if err := c.Do(ctx, token, queryAdminClubs, clubsVars{First: pageSize, After: after}, &resp); err != nil {
			return nil, err
		}
		for _, e := range resp.Me.MemberOf.Edges {
			n := e.Node
			if n.Game != GamePGO || !n.AmIAdmin {
				continue
			}
			id := strings.TrimSpace(n.ID)
			if id == "" {
				continue
			}
			if _, ok := seen[id]; ok {
				continue
			}
			seen[id] = struct{}{}
			out = append(out, id)
		}
		if !resp.Me.MemberOf.PageInfo.HasNextPage || resp.Me.MemberOf.PageInfo.EndCursor == "" {
			break
		}
		after = resp.Me.MemberOf.PageInfo.EndCursor
	}
	return out, nil
}
