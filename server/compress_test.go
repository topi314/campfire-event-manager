package server

import (
	"compress/gzip"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestGzipJSON(t *testing.T) {
	payload := map[string]string{"data": strings.Repeat("template ", 500)}
	h := gzipJSON(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/templates":
			writeJSON(w, http.StatusOK, payload)
		case "/api/missing":
			writeError(w, http.StatusNotFound, "nope")
		default:
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write([]byte("png"))
		}
	}))
	do := func(path string, gz bool) *http.Response {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		if gz {
			req.Header.Set("Accept-Encoding", "gzip")
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec.Result()
	}

	res := do("/api/templates", true)
	if res.Header.Get("Content-Encoding") != "gzip" {
		t.Fatal("json not gzipped")
	}
	zr, err := gzip.NewReader(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(zr)
	if !strings.Contains(string(body), "template template") {
		t.Fatalf("bad body %q", body[:40])
	}

	if res := do("/api/templates", false); res.Header.Get("Content-Encoding") != "" {
		t.Fatal("gzipped without Accept-Encoding")
	}
	if res := do("/api/missing", true); res.Header.Get("Content-Encoding") != "" || res.StatusCode != 404 {
		t.Fatal("error responses should pass through untouched")
	}
	if res := do("/api/covers/1", true); res.Header.Get("Content-Encoding") != "" {
		t.Fatal("covers should not be gzipped")
	}
}
