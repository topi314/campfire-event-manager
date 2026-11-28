//go:build !dev

package server

import "net/http"

// registerDevRoutes is a no-op outside `-tags dev` builds; see dev_login.go.
func (s *Server) registerDevRoutes(*http.ServeMux) {}
