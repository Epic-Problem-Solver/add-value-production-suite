package main

import (
	"bytes"
	"context"
	"embed"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path"
	"runtime"
	"strings"
	"syscall"
	"time"
)

// version is overridden at build time via -ldflags "-X main.version=vX.Y.Z".
var version = "dev"

//go:embed all:site
var embeddedSite embed.FS

var pinnedMIME = map[string]string{
	".html":        "text/html; charset=utf-8",
	".js":          "text/javascript; charset=utf-8",
	".mjs":         "text/javascript; charset=utf-8",
	".css":         "text/css; charset=utf-8",
	".json":        "application/json; charset=utf-8",
	".webmanifest": "application/manifest+json; charset=utf-8",
	".wasm":        "application/wasm",
	".svg":         "image/svg+xml",
	".png":         "image/png",
	".jpg":         "image/jpeg",
	".jpeg":        "image/jpeg",
	".webp":        "image/webp",
	".ico":         "image/x-icon",
	".woff2":       "font/woff2",
	".ttf":         "font/ttf",
	".pdf":         "application/pdf",
	".txt":         "text/plain; charset=utf-8",
}

func main() {
	noOpen := flag.Bool("no-open", false, "do not launch the system browser automatically")
	showVersion := flag.Bool("version", false, "print launcher version and exit")
	flag.Parse()

	if *showVersion {
		fmt.Printf("Add Value Production Suite %s\n", version)
		return
	}

	addr := os.Getenv("AVPS_ADDR")
	if addr == "" {
		addr = "127.0.0.1:8742"
	}

	host, port, err := net.SplitHostPort(addr)
	if err != nil || host != "127.0.0.1" || port == "" {
		fmt.Fprintf(os.Stderr, "Invalid listen address %q; launcher binds 127.0.0.1 only.\n", addr)
		os.Exit(1)
	}

	siteFS, err := fs.Sub(embeddedSite, "site")
	if err != nil {
		fmt.Fprintf(os.Stderr, "Embedded site unavailable: %v\n", err)
		os.Exit(1)
	}

	appURL := fmt.Sprintf("http://localhost:%s", port)

	ln, err := net.Listen("tcp", addr)
	if err != nil {
		if pingExisting(addr, port) {
			if !*noOpen {
				_ = openBrowser(appURL)
			}
			fmt.Printf("Add Value Production Suite is already running at %s\n", appURL)
			os.Exit(0)
		}
		fmt.Fprintf(os.Stderr, "Port %s is in use by another program. Close that program and run this again.\n", port)
		os.Exit(1)
	}

	srv := &http.Server{
		Handler:           newHandler(siteFS, port, version),
		ReadHeaderTimeout: 10 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	errCh := make(chan error, 1)
	go func() {
		if serveErr := srv.Serve(ln); serveErr != nil && !errors.Is(serveErr, http.ErrServerClosed) {
			errCh <- serveErr
		}
		close(errCh)
	}()

	fmt.Printf("Add Value Production Suite %s\n", version)
	fmt.Printf("Running at %s\n", appURL)
	fmt.Println("Close this window to stop it. Installed copies keep working offline.")

	if !*noOpen {
		if openErr := openBrowser(appURL); openErr != nil {
			fmt.Printf("Could not open browser automatically (%v). Open %s in Edge or Chrome.\n", openErr, appURL)
		}
	}

	select {
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdownCtx)
	case serveErr := <-errCh:
		if serveErr != nil {
			fmt.Fprintf(os.Stderr, "Server stopped unexpectedly: %v\n", serveErr)
			os.Exit(1)
		}
	}
}

func newHandler(siteFS fs.FS, port string, ver string) http.Handler {
	canonicalHost := strings.ToLower("localhost:" + port)
	loopbackHost := strings.ToLower("127.0.0.1:" + port)

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		reqHost := strings.ToLower(strings.TrimSpace(r.Host))
		if reqHost == loopbackHost {
			target := "http://" + canonicalHost + r.URL.RequestURI()
			http.Redirect(w, r, target, http.StatusFound)
			return
		}
		if reqHost != canonicalHost {
			http.Error(w, "Misdirected Request", http.StatusMisdirectedRequest)
			return
		}

		if r.URL.Path == "/__avps/ping" {
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			w.Header().Set("Cache-Control", "no-store")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.WriteHeader(http.StatusOK)
			if r.Method != http.MethodHead {
				_, _ = fmt.Fprintf(w, "avps-launcher %s\n", ver)
			}
			return
		}

		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
			return
		}

		serveSiteFile(w, r, siteFS)
	})
}

func serveSiteFile(w http.ResponseWriter, r *http.Request, siteFS fs.FS) {
	cleaned := path.Clean("/" + r.URL.Path)
	rel := strings.TrimPrefix(cleaned, "/")
	if rel == "" {
		rel = "index.html"
	}

	if hasDotSegment(rel) {
		http.NotFound(w, r)
		return
	}

	data, resolved, err := readEmbeddedFile(siteFS, rel)
	if err != nil {
		if path.Ext(rel) == "" {
			data, resolved, err = readEmbeddedFile(siteFS, "index.html")
		}
		if err != nil {
			http.NotFound(w, r)
			return
		}
	}

	ext := strings.ToLower(path.Ext(resolved))
	contentType, ok := pinnedMIME[ext]
	if !ok {
		contentType = "application/octet-stream"
	}

	w.Header().Set("Content-Type", contentType)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", cacheHeaderFor(resolved))

	http.ServeContent(w, r, path.Base(resolved), time.Time{}, bytes.NewReader(data))
}

func readEmbeddedFile(siteFS fs.FS, rel string) ([]byte, string, error) {
	info, err := fs.Stat(siteFS, rel)
	if err != nil {
		return nil, "", err
	}
	if info.IsDir() {
		rel = path.Join(rel, "index.html")
	}
	data, err := fs.ReadFile(siteFS, rel)
	if err != nil {
		return nil, "", err
	}
	return data, rel, nil
}

func hasDotSegment(rel string) bool {
	for _, part := range strings.Split(rel, "/") {
		if strings.HasPrefix(part, ".") {
			return true
		}
	}
	return false
}

func cacheHeaderFor(rel string) string {
	base := path.Base(rel)
	if base == "index.html" || base == "sw.js" || base == "manifest.webmanifest" || strings.HasPrefix(base, "workbox-") {
		return "no-cache"
	}
	if strings.HasPrefix(rel, "assets/") {
		return "public, max-age=31536000, immutable"
	}
	return "no-cache"
}

func pingExisting(addr string, port string) bool {
	client := &http.Client{
		Timeout: 1500 * time.Millisecond,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	req, err := http.NewRequest(http.MethodGet, fmt.Sprintf("http://%s/__avps/ping", addr), nil)
	if err != nil {
		return false
	}
	req.Host = "localhost:" + port
	resp, err := client.Do(req)
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return false
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 128))
	if err != nil {
		return false
	}
	return strings.HasPrefix(string(body), "avps-launcher")
}

func openBrowser(targetURL string) error {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", targetURL)
	case "darwin":
		cmd = exec.Command("open", targetURL)
	default:
		cmd = exec.Command("xdg-open", targetURL)
	}
	return cmd.Start()
}
