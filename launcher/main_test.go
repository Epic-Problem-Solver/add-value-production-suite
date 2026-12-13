package main

import (
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func testSiteFS() fstest.MapFS {
	return fstest.MapFS{
		"index.html":               {Data: []byte("<!doctype html><title>AVPS</title>")},
		"sw.js":                    {Data: []byte("// sw")},
		"manifest.webmanifest":     {Data: []byte(`{"name":"AVPS"}`)},
		"assets/app-abc123.js":     {Data: []byte("console.log('ok')")},
		"assets/style-abc123.css":  {Data: []byte("body{}")},
		"icon-192.png":             {Data: []byte{0x89, 0x50, 0x4e, 0x47}},
		".gitkeep":                 {Data: []byte("")},
	}
}

func TestHostEnforcementAndHeaders(t *testing.T) {
	handler := newHandler(testSiteFS(), "8742", "v0.1.0")

	t.Run("serves app on localhost:8742 with no-cache on index.html", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "http://localhost:8742/", nil)
		req.Host = "localhost:8742"
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d", rec.Code)
		}
		if got := rec.Header().Get("Content-Type"); got != "text/html; charset=utf-8" {
			t.Fatalf("unexpected content-type: %q", got)
		}
		if got := rec.Header().Get("Cache-Control"); got != "no-cache" {
			t.Fatalf("expected no-cache on index.html, got %q", got)
		}
		if !strings.Contains(rec.Body.String(), "AVPS") {
			t.Fatalf("unexpected body: %q", rec.Body.String())
		}
	})

	t.Run("redirects 127.0.0.1:8742 to localhost:8742 preserving path and query", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:8742/demo?a=1", nil)
		req.Host = "127.0.0.1:8742"
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusFound {
			t.Fatalf("expected 302, got %d", rec.Code)
		}
		if got := rec.Header().Get("Location"); got != "http://localhost:8742/demo?a=1" {
			t.Fatalf("unexpected redirect location: %q", got)
		}
	})

	t.Run("rejects unknown Host headers with 421", func(t *testing.T) {
		for _, host := range []string{"evil.example:8742", "localhost:9999", "192.168.1.5:8742"} {
			req := httptest.NewRequest(http.MethodGet, "http://localhost:8742/", nil)
			req.Host = host
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)

			if rec.Code != http.StatusMisdirectedRequest {
				t.Fatalf("host %q: expected 421, got %d", host, rec.Code)
			}
		}
	})

	t.Run("pins MIME types and cache rules for js and sw.js", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "http://localhost:8742/assets/app-abc123.js", nil)
		req.Host = "localhost:8742"
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d", rec.Code)
		}
		if got := rec.Header().Get("Content-Type"); got != "text/javascript; charset=utf-8" {
			t.Fatalf("unexpected js content-type: %q", got)
		}
		if got := rec.Header().Get("Cache-Control"); !strings.Contains(got, "immutable") {
			t.Fatalf("expected immutable cache-control on asset, got %q", got)
		}

		swReq := httptest.NewRequest(http.MethodGet, "http://localhost:8742/sw.js", nil)
		swReq.Host = "localhost:8742"
		swRec := httptest.NewRecorder()
		handler.ServeHTTP(swRec, swReq)
		if swRec.Code != http.StatusOK {
			t.Fatalf("expected 200 for sw.js, got %d", swRec.Code)
		}
		if got := swRec.Header().Get("Content-Type"); got != "text/javascript; charset=utf-8" {
			t.Fatalf("unexpected sw.js content-type: %q", got)
		}
		if got := swRec.Header().Get("Cache-Control"); got != "no-cache" {
			t.Fatalf("expected no-cache for sw.js, got %q", got)
		}
	})

	t.Run("blocks dotfiles and missing assets", func(t *testing.T) {
		for _, p := range []string{"/.gitkeep", "/missing.js"} {
			req := httptest.NewRequest(http.MethodGet, "http://localhost:8742"+p, nil)
			req.Host = "localhost:8742"
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)
			if rec.Code != http.StatusNotFound {
				t.Fatalf("path %q: expected 404, got %d", p, rec.Code)
			}
		}
	})
}

func TestPingExisting(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen failed: %v", err)
	}
	defer ln.Close()

	_, port, err := net.SplitHostPort(ln.Addr().String())
	if err != nil {
		t.Fatalf("split host port failed: %v", err)
	}

	srv := &http.Server{Handler: newHandler(testSiteFS(), port, "v0.1.0")}
	go func() {
		_ = srv.Serve(ln)
	}()
	defer srv.Close()

	if !pingExisting(ln.Addr().String(), port) {
		t.Fatal("expected pingExisting to detect running launcher")
	}

	// Verify another HTTP server without /__avps/ping is NOT treated as our launcher.
	otherLn, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("other listen failed: %v", err)
	}
	defer otherLn.Close()
	_, otherPort, _ := net.SplitHostPort(otherLn.Addr().String())
	otherSrv := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = io.WriteString(w, "some other app")
	})}
	go func() {
		_ = otherSrv.Serve(otherLn)
	}()
	defer otherSrv.Close()

	if pingExisting(otherLn.Addr().String(), otherPort) {
		t.Fatal("expected pingExisting to return false for unrelated server")
	}
}
