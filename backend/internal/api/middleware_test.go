package api

import (
	"compress/gzip"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCompressionShrinksTextResponses(t *testing.T) {
	payload := strings.Repeat("charge console dashboard payload ", 200)
	handler := WithCompression(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_, _ = io.WriteString(w, payload)
	}))

	request := httptest.NewRequest(http.MethodGet, "/api/piles", nil)
	request.Header.Set("Accept-Encoding", "gzip")
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)

	if got := recorder.Header().Get("Content-Encoding"); got != "gzip" {
		t.Fatalf("Content-Encoding = %q, want gzip", got)
	}
	if !strings.Contains(recorder.Header().Get("Vary"), "Accept-Encoding") {
		t.Fatalf("Vary = %q, want it to include Accept-Encoding", recorder.Header().Get("Vary"))
	}
	if recorder.Body.Len() >= len(payload) {
		t.Fatalf("compressed body is %d bytes, want fewer than the %d byte payload", recorder.Body.Len(), len(payload))
	}

	reader, err := gzip.NewReader(recorder.Body)
	if err != nil {
		t.Fatalf("gzip.NewReader: %v", err)
	}
	decoded, err := io.ReadAll(reader)
	if err != nil {
		t.Fatalf("read compressed body: %v", err)
	}
	if string(decoded) != payload {
		t.Fatalf("decompressed body does not match the original payload")
	}
}

func TestCompressionSkipsStreamAndUnsupportedClients(t *testing.T) {
	handler := WithCompression(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = io.WriteString(w, "event: snapshot\ndata: {}\n\n")
	}))

	stream := httptest.NewRequest(http.MethodGet, streamPath, nil)
	stream.Header.Set("Accept-Encoding", "gzip")
	streamRecorder := httptest.NewRecorder()
	handler.ServeHTTP(streamRecorder, stream)
	if got := streamRecorder.Header().Get("Content-Encoding"); got != "" {
		t.Fatalf("SSE Content-Encoding = %q, want it left uncompressed", got)
	}

	plain := httptest.NewRequest(http.MethodGet, "/api/piles", nil)
	plainRecorder := httptest.NewRecorder()
	handler.ServeHTTP(plainRecorder, plain)
	if got := plainRecorder.Header().Get("Content-Encoding"); got != "" {
		t.Fatalf("client without Accept-Encoding got %q, want an uncompressed response", got)
	}
}

func TestCompressionLeavesBinaryAndNotModifiedAlone(t *testing.T) {
	binary := WithCompression(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write([]byte{0x89, 0x50, 0x4e, 0x47})
	}))
	request := httptest.NewRequest(http.MethodGet, "/icon.png", nil)
	request.Header.Set("Accept-Encoding", "gzip")
	recorder := httptest.NewRecorder()
	binary.ServeHTTP(recorder, request)
	if got := recorder.Header().Get("Content-Encoding"); got != "" {
		t.Fatalf("png Content-Encoding = %q, want it left uncompressed", got)
	}

	notModified := WithCompression(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/css")
		w.WriteHeader(http.StatusNotModified)
	}))
	cached := httptest.NewRequest(http.MethodGet, "/_next/static/app.css", nil)
	cached.Header.Set("Accept-Encoding", "gzip")
	cachedRecorder := httptest.NewRecorder()
	notModified.ServeHTTP(cachedRecorder, cached)
	if got := cachedRecorder.Header().Get("Content-Encoding"); got != "" {
		t.Fatalf("304 Content-Encoding = %q, want no body encoding", got)
	}
}

func TestAcceptsGzipHonoursQualityValues(t *testing.T) {
	cases := map[string]bool{
		"":                      false,
		"gzip":                  true,
		"gzip, deflate, br":     true,
		"br;q=1.0, gzip;q=0.8":  true,
		"gzip;q=0":              false,
		"gzip;q=0.0":            false,
		"identity":              false,
		"deflate, gzip;q=0.001": true,
	}
	for header, want := range cases {
		if got := acceptsGzip(header); got != want {
			t.Fatalf("acceptsGzip(%q) = %v, want %v", header, got, want)
		}
	}
}

func TestCacheHeadersSeparateHashedAssetsFromHTMLAndAPI(t *testing.T) {
	handler := WithCacheHeaders(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
	cases := map[string]string{
		"/_next/static/chunks/app.js":        "public, max-age=31536000, immutable",
		"/favicon.ico?603d046c9a6fdfbb":      "public, max-age=31536000, immutable",
		"/favicon.ico?arbitrary=1":           "public, max-age=86400",
		"/favicon.ico":                       "public, max-age=86400",
		"/dashboard/index.html":              "public, no-cache, no-transform",
		"/":                                  "public, no-cache, no-transform",
		"/api/piles":                         "no-store",
	}
	for path, want := range cases {
		recorder := httptest.NewRecorder()
		handler.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, path, nil))
		if got := recorder.Header().Get("Cache-Control"); got != want {
			t.Fatalf("Cache-Control for %s = %q, want %q", path, got, want)
		}
	}
}

func TestSecurityHeadersAreSetOnEveryResponse(t *testing.T) {
	handler := WithSecurityHeaders(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/dashboard/", nil))

	expected := map[string]string{
		"X-Content-Type-Options": "nosniff",
		"X-Frame-Options":        "DENY",
		"Referrer-Policy":        "same-origin",
	}
	for name, want := range expected {
		if got := recorder.Header().Get(name); got != want {
			t.Fatalf("%s = %q, want %q", name, got, want)
		}
	}
	policy := recorder.Header().Get("Content-Security-Policy")
	for _, directive := range []string{
		"frame-ancestors 'none'",
		"object-src 'none'",
		"base-uri 'none'",
		"frame-src 'none'",
		"script-src 'self' https://static.cloudflareinsights.com",
		"connect-src 'self' https://cloudflareinsights.com",
	} {
		if !strings.Contains(policy, directive) {
			t.Fatalf("CSP %q is missing %q", policy, directive)
		}
	}
	if strings.Contains(policy, "script-src 'self' 'unsafe-inline'") {
		t.Fatalf("CSP %q must not allow unsafe-inline scripts", policy)
	}
	if recorder.Header().Get("Strict-Transport-Security") != "" {
		t.Fatalf("HSTS must not be sent over plaintext http")
	}
}

func TestStaticPolicyHashesInlineScripts(t *testing.T) {
	policy := staticPolicy([]byte(`<html><script>window.__BOOT__=1</script></html>`))
	if strings.Contains(policy, "script-src 'self' 'unsafe-inline'") || !strings.Contains(policy, "'sha256-") {
		t.Fatalf("static policy did not replace inline script allowance: %s", policy)
	}
	if !strings.Contains(policy, "https://static.cloudflareinsights.com") || !strings.Contains(policy, "connect-src 'self' https://cloudflareinsights.com") {
		t.Fatalf("static policy dropped Cloudflare Web Analytics allowance: %s", policy)
	}
}

func TestRequestBodyLimitBeforeDispatch(t *testing.T) {
	for _, route := range []string{"/api/auth/login", "/api/cookie", "/api/stream", "/future-upload"} {
		for _, contentType := range []string{"application/json", "application/x-www-form-urlencoded"} {
			for _, chunked := range []bool{false, true} {
				t.Run(route+contentType+fmt.Sprint(chunked), func(t *testing.T) {
					called := false
					handler := WithRequestBodyLimit(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { called = true }))
					request := httptest.NewRequest(http.MethodPost, route, strings.NewReader(strings.Repeat("x", int(MaxRequestBodyBytes)+1)))
					request.Header.Set("Content-Type", contentType)
					if chunked {
						request.ContentLength = -1
						request.TransferEncoding = []string{"chunked"}
					}
					recorder := httptest.NewRecorder()
					handler.ServeHTTP(recorder, request)
					if recorder.Code != http.StatusRequestEntityTooLarge || called {
						t.Fatalf("status=%d handler called=%v", recorder.Code, called)
					}
				})
			}
		}
	}
}

func TestRequestBodyLimitPreservesExactBody(t *testing.T) {
	payload := strings.Repeat("x", int(MaxRequestBodyBytes))
	handler := WithRequestBodyLimit(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		if err != nil || string(body) != payload {
			t.Fatalf("body changed: length=%d error=%v", len(body), err)
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, httptest.NewRequest(http.MethodPost, "/api/test", strings.NewReader(payload)))
	if recorder.Code != http.StatusNoContent {
		t.Fatalf("status=%d", recorder.Code)
	}
}

func TestDecodeJSONRejectsOversizedTrailingWhitespace(t *testing.T) {
	request := httptest.NewRequest(http.MethodPost, "/api/test", strings.NewReader(`{}`+strings.Repeat(" ", 64)))
	request.Header.Set("Content-Type", "application/json")
	recorder := httptest.NewRecorder()
	var target struct{}
	if decodeJSON(recorder, request, 32, &target) || recorder.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("status=%d, want 413", recorder.Code)
	}
}

func TestStaticHandlerRoutesAndBlocksDirectoryListing(t *testing.T) {
	dir := t.TempDir()
	for _, rel := range []string{
		"index.html",
		"dashboard/index.html",
		"login/index.html",
		"_next/static/chunks/app.js",
	} {
		full := filepath.Join(dir, rel)
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatalf("mkdir %s: %v", rel, err)
		}
		if err := os.WriteFile(full, []byte("<html><script>console.log(1)</script></html>"), 0o644); err != nil {
			t.Fatalf("write %s: %v", rel, err)
		}
	}

	handler := StaticHandler(dir)
	tests := []struct {
		path   string
		status int
	}{
		{"/", http.StatusOK},
		{"/dashboard/", http.StatusOK},
		{"/dashboard", http.StatusMovedPermanently},
		{"/login", http.StatusMovedPermanently},
		{"/_next/static/chunks/app.js", http.StatusOK},
		{"/_next/static", http.StatusNotFound},
		{"/_next/static/", http.StatusNotFound},
		{"/_next/static/chunks", http.StatusNotFound},
		{"/_next/static/chunks/", http.StatusNotFound},
	}
	for _, tc := range tests {
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, tc.path, nil))
		if rec.Code != tc.status {
			t.Fatalf("GET %s: status=%d, want %d", tc.path, rec.Code, tc.status)
		}
	}
}

func TestStaticHandlerCachesHTMLWithETagAndInvalidatesOnChange(t *testing.T) {
	dir := t.TempDir()
	indexPath := filepath.Join(dir, "index.html")
	v1 := "<html><script>console.log('v1')</script></html>"
	if err := os.WriteFile(indexPath, []byte(v1), 0o644); err != nil {
		t.Fatalf("write v1: %v", err)
	}

	handler := StaticHandler(dir)
	rec1 := httptest.NewRecorder()
	handler.ServeHTTP(rec1, httptest.NewRequest(http.MethodGet, "/", nil))
	if rec1.Code != http.StatusOK {
		t.Fatalf("first status=%d, want 200", rec1.Code)
	}
	etag1 := rec1.Header().Get("ETag")
	csp1 := rec1.Header().Get("Content-Security-Policy")
	if !strings.HasPrefix(etag1, `W/"`) || !strings.Contains(csp1, "sha256-") {
		t.Fatalf("missing weak ETag or CSP hash: etag=%q csp=%q", etag1, csp1)
	}

	req304 := httptest.NewRequest(http.MethodGet, "/", nil)
	req304.Header.Set("If-None-Match", etag1)
	rec304 := httptest.NewRecorder()
	handler.ServeHTTP(rec304, req304)
	if rec304.Code != http.StatusNotModified {
		t.Fatalf("conditional status=%d, want 304", rec304.Code)
	}

	v2 := "<html><script>console.log('v2-updated-script')</script></html>"
	if err := os.WriteFile(indexPath, []byte(v2), 0o644); err != nil {
		t.Fatalf("write v2: %v", err)
	}
	rec2 := httptest.NewRecorder()
	handler.ServeHTTP(rec2, httptest.NewRequest(http.MethodGet, "/", nil))
	if rec2.Code != http.StatusOK {
		t.Fatalf("updated status=%d, want 200", rec2.Code)
	}
	if rec2.Header().Get("ETag") == etag1 || rec2.Header().Get("Content-Security-Policy") == csp1 {
		t.Fatalf("cache did not invalidate on file update: etag=%q csp=%q", rec2.Header().Get("ETag"), rec2.Header().Get("Content-Security-Policy"))
	}
	if rec2.Body.String() != v2 {
		t.Fatalf("body=%q, want %q", rec2.Body.String(), v2)
	}
}

func TestStaticHandlerNotFoundRoutesAndCacheHeaders(t *testing.T) {
	dir := t.TempDir()
	notFoundHTML := "<html><script>console.log('404')</script><body>Not Found Page</body></html>"
	if err := os.WriteFile(filepath.Join(dir, "404.html"), []byte(notFoundHTML), 0o644); err != nil {
		t.Fatalf("write 404.html: %v", err)
	}

	handler := WithCacheHeaders(StaticHandler(dir))

	// Missing frontend route serves 404.html with hashed CSP and no-store cache header.
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/missing-page", nil))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("GET /missing-page status=%d, want 404", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), "Not Found Page") {
		t.Fatalf("GET /missing-page body=%q, want 404.html content", rec.Body.String())
	}
	if !strings.Contains(rec.Header().Get("Content-Security-Policy"), "sha256-") {
		t.Fatalf("GET /missing-page missing CSP hash: %q", rec.Header().Get("Content-Security-Policy"))
	}
	if rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("GET /missing-page Cache-Control=%q, want no-store", rec.Header().Get("Cache-Control"))
	}

	// HEAD skips body write.
	headRec := httptest.NewRecorder()
	handler.ServeHTTP(headRec, httptest.NewRequest(http.MethodHead, "/missing-page", nil))
	if headRec.Code != http.StatusNotFound || headRec.Body.Len() != 0 {
		t.Fatalf("HEAD /missing-page status=%d len=%d", headRec.Code, headRec.Body.Len())
	}

	// Unknown /api/ and missing /_next/static/ assets must stay plain 404 with no-store.
	for _, target := range []string{"/api/unknown", "/_next/static/chunks/missing.js", "/_next/static/chunks"} {
		assetRec := httptest.NewRecorder()
		handler.ServeHTTP(assetRec, httptest.NewRequest(http.MethodGet, target, nil))
		if assetRec.Code != http.StatusNotFound {
			t.Fatalf("GET %s status=%d, want 404", target, assetRec.Code)
		}
		if strings.Contains(assetRec.Body.String(), "Not Found Page") {
			t.Fatalf("GET %s must not serve 404.html", target)
		}
		if assetRec.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("GET %s Cache-Control=%q, want no-store", target, assetRec.Header().Get("Cache-Control"))
		}
	}
}

func TestStaticHandlerServesPrecompressedBrotliAndGzipAndPreloadLink(t *testing.T) {
	dir := t.TempDir()
	jsDir := filepath.Join(dir, "_next", "static", "chunks")
	if err := os.MkdirAll(jsDir, 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	jsPath := filepath.Join(jsDir, "app.js")
	jsRaw := []byte(strings.Repeat("console.log('charge');", 100))
	jsBr := []byte("fake-brotli-stream")
	jsGz := gzipBytes(jsRaw)
	if err := os.WriteFile(jsPath, jsRaw, 0o644); err != nil {
		t.Fatalf("write js: %v", err)
	}
	if err := os.WriteFile(jsPath+".br", jsBr, 0o644); err != nil {
		t.Fatalf("write js.br: %v", err)
	}
	if err := os.WriteFile(jsPath+".gz", jsGz, 0o644); err != nil {
		t.Fatalf("write js.gz: %v", err)
	}

	htmlPath := filepath.Join(dir, "index.html")
	htmlRaw := []byte(`<html><head><link rel="stylesheet" href="/_next/static/css/app.css"/></head><body>` + strings.Repeat("<p>charge console</p>", 60) + `</body></html>`)
	htmlBr := []byte("fake-html-br")
	if err := os.WriteFile(htmlPath, htmlRaw, 0o644); err != nil {
		t.Fatalf("write html: %v", err)
	}
	if err := os.WriteFile(htmlPath+".br", htmlBr, 0o644); err != nil {
		t.Fatalf("write html.br: %v", err)
	}

	handler := WithCacheHeaders(WithCompression(StaticHandler(dir)))

	// Client accepting br gets pre-compressed .br with original Content-Type and Content-Length preserved.
	reqBr := httptest.NewRequest(http.MethodGet, "/_next/static/chunks/app.js", nil)
	reqBr.Header.Set("Accept-Encoding", "gzip, deflate, br")
	recBr := httptest.NewRecorder()
	handler.ServeHTTP(recBr, reqBr)
	if recBr.Code != http.StatusOK || recBr.Header().Get("Content-Encoding") != "br" {
		t.Fatalf("br JS: status=%d encoding=%q", recBr.Code, recBr.Header().Get("Content-Encoding"))
	}
	if !strings.HasPrefix(recBr.Header().Get("Content-Type"), "application/javascript") {
		t.Fatalf("br JS Content-Type=%q", recBr.Header().Get("Content-Type"))
	}
	if recBr.Body.String() != string(jsBr) {
		t.Fatalf("br JS body mismatch: got %q", recBr.Body.String())
	}
	if recBr.Header().Get("Content-Length") == "" {
		t.Fatalf("expected Content-Length preserved for pre-compressed .br response")
	}

	// Client accepting only gzip gets pre-compressed .gz without double compression.
	reqGz := httptest.NewRequest(http.MethodGet, "/_next/static/chunks/app.js", nil)
	reqGz.Header.Set("Accept-Encoding", "gzip")
	recGz := httptest.NewRecorder()
	handler.ServeHTTP(recGz, reqGz)
	if recGz.Code != http.StatusOK || recGz.Header().Get("Content-Encoding") != "gzip" {
		t.Fatalf("gz JS: status=%d encoding=%q", recGz.Code, recGz.Header().Get("Content-Encoding"))
	}
	zr, err := gzip.NewReader(recGz.Body)
	if err != nil {
		t.Fatalf("gzip.NewReader: %v", err)
	}
	decoded, err := io.ReadAll(zr)
	if err != nil || string(decoded) != string(jsRaw) {
		t.Fatalf("gz JS decoded mismatch: err=%v len=%d", err, len(decoded))
	}

	// HTML returns Link preload header and serves pre-compressed .br / in-memory .gz cleanly.
	reqHTMLBr := httptest.NewRequest(http.MethodGet, "/", nil)
	reqHTMLBr.Header.Set("Accept-Encoding", "br, gzip")
	recHTMLBr := httptest.NewRecorder()
	handler.ServeHTTP(recHTMLBr, reqHTMLBr)
	if recHTMLBr.Code != http.StatusOK || recHTMLBr.Header().Get("Content-Encoding") != "br" {
		t.Fatalf("br HTML: status=%d encoding=%q", recHTMLBr.Code, recHTMLBr.Header().Get("Content-Encoding"))
	}
	if gotLink := recHTMLBr.Header().Get("Link"); gotLink != "</_next/static/css/app.css>; rel=preload; as=style" {
		t.Fatalf("HTML Link header = %q", gotLink)
	}
	if recHTMLBr.Body.String() != string(htmlBr) {
		t.Fatalf("br HTML body mismatch")
	}

	// HTML gzip fallback (when no .gz file on disk) uses in-memory cached gzip.
	reqHTMLGz := httptest.NewRequest(http.MethodGet, "/", nil)
	reqHTMLGz.Header.Set("Accept-Encoding", "gzip")
	recHTMLGz := httptest.NewRecorder()
	handler.ServeHTTP(recHTMLGz, reqHTMLGz)
	if recHTMLGz.Code != http.StatusOK || recHTMLGz.Header().Get("Content-Encoding") != "gzip" {
		t.Fatalf("gz HTML: status=%d encoding=%q", recHTMLGz.Code, recHTMLGz.Header().Get("Content-Encoding"))
	}
	hzr, err := gzip.NewReader(recHTMLGz.Body)
	if err != nil {
		t.Fatalf("html gzip.NewReader: %v", err)
	}
	hDecoded, err := io.ReadAll(hzr)
	if err != nil || string(hDecoded) != string(htmlRaw) {
		t.Fatalf("gz HTML decoded mismatch: err=%v", err)
	}

	// RFC 9110 q-value ordering prefers higher-q gzip over lower-q br, and ignores invalid q>1/Inf.
	reqQ := httptest.NewRequest(http.MethodGet, "/_next/static/chunks/app.js", nil)
	reqQ.Header.Set("Accept-Encoding", "gzip;q=1.0, br;q=0.5")
	recQ := httptest.NewRecorder()
	handler.ServeHTTP(recQ, reqQ)
	if recQ.Code != http.StatusOK || recQ.Header().Get("Content-Encoding") != "gzip" {
		t.Fatalf("q-value preference: status=%d encoding=%q, want gzip", recQ.Code, recQ.Header().Get("Content-Encoding"))
	}
	if encodingQuality("br;q=Inf, gzip;q=2.0", "br") != 0 || encodingQuality("br;q=Inf, gzip;q=2.0", "gzip") != 0 {
		t.Fatalf("invalid q-values must be rejected")
	}

	// 412 Precondition Failed must clear Content-Encoding and Content-Length (valid HTTP framing).
	req412 := httptest.NewRequest(http.MethodGet, "/_next/static/chunks/app.js", nil)
	req412.Header.Set("Accept-Encoding", "br")
	req412.Header.Set("If-Match", `"never-matches"`)
	rec412 := httptest.NewRecorder()
	handler.ServeHTTP(rec412, req412)
	if rec412.Code != http.StatusPreconditionFailed {
		t.Fatalf("If-Match status=%d, want 412", rec412.Code)
	}
	if rec412.Header().Get("Content-Encoding") != "" || rec412.Header().Get("Content-Length") != "" {
		t.Fatalf("412 leaked encoding/length headers: encoding=%q length=%q", rec412.Header().Get("Content-Encoding"), rec412.Header().Get("Content-Length"))
	}

	// 304 Not Modified on pre-compressed asset must omit Content-Encoding and Content-Length.
	req304 := httptest.NewRequest(http.MethodGet, "/_next/static/chunks/app.js", nil)
	req304.Header.Set("Accept-Encoding", "br")
	req304.Header.Set("If-None-Match", recBr.Header().Get("ETag"))
	rec304 := httptest.NewRecorder()
	handler.ServeHTTP(rec304, req304)
	if rec304.Code != http.StatusNotModified {
		t.Fatalf("If-None-Match br status=%d, want 304", rec304.Code)
	}
	if rec304.Header().Get("Content-Encoding") != "" || rec304.Header().Get("Content-Length") != "" {
		t.Fatalf("304 leaked encoding/length headers: encoding=%q length=%q", rec304.Header().Get("Content-Encoding"), rec304.Header().Get("Content-Length"))
	}

	// 416 Range Not Satisfiable on pre-compressed asset must clear Content-Encoding.
	req416 := httptest.NewRequest(http.MethodGet, "/_next/static/chunks/app.js", nil)
	req416.Header.Set("Accept-Encoding", "br")
	req416.Header.Set("Range", "bytes=999999-")
	rec416 := httptest.NewRecorder()
	handler.ServeHTTP(rec416, req416)
	if rec416.Code != http.StatusRequestedRangeNotSatisfiable {
		t.Fatalf("unsatisfiable range status=%d, want 416", rec416.Code)
	}
	if rec416.Header().Get("Content-Encoding") != "" {
		t.Fatalf("416 leaked Content-Encoding=%q", rec416.Header().Get("Content-Encoding"))
	}

	// Direct requests to internal .br / .gz sidecars must return 404 with no-store.
	for _, sidecar := range []string{"/_next/static/chunks/app.js.br", "/_next/static/chunks/app.js.gz", "/index.html.br"} {
		recSide := httptest.NewRecorder()
		handler.ServeHTTP(recSide, httptest.NewRequest(http.MethodGet, sidecar, nil))
		if recSide.Code != http.StatusNotFound || recSide.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("GET %s: status=%d cache=%q, want 404 no-store", sidecar, recSide.Code, recSide.Header().Get("Cache-Control"))
		}
	}
}
