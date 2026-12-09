package api

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"mime"
	"net/http"
	"path"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"charge-dashboard/internal/security"
)

var (
	inlineScriptPattern = regexp.MustCompile(`(?is)<script\b[^>]*>(.*?)</script\s*>`)
	stylesheetHrefRe    = regexp.MustCompile(`(?i)<link\b[^>]*rel=["']stylesheet["'][^>]*href=["'](/_next/static/css/[^"']+\.css)["']`)
)

type cachedHTML struct {
	modTime      time.Time
	size         int64
	body         []byte
	gzBody       []byte
	brBody       []byte
	csp          string
	etag         string
	etagGz       string
	etagBr       string
	preloadLinks []string
}

// StaticHandler hashes the same bytes it serves, so a build replacement never
// combines new HTML with a stale policy. Only trusted exported HTML is hashed.
// When pre-compressed .br / .gz sidecar files exist (produced by build:static),
// StaticHandler serves them directly with Content-Length preserved and zero
// per-request compression CPU.
func StaticHandler(directory string) http.Handler {
	root := http.Dir(directory)
	files := http.FileServer(root)
	var cacheMu sync.RWMutex
	htmlCache := make(map[string]cachedHTML)

	loadSidecar := func(name string, modTime time.Time) []byte {
		file, err := root.Open(name)
		if err != nil {
			return nil
		}
		defer file.Close()
		info, err := file.Stat()
		if err != nil || !info.Mode().IsRegular() || info.Size() == 0 {
			return nil
		}
		if info.ModTime().Before(modTime.Add(-2 * time.Second)) {
			return nil
		}
		data, err := security.ReadLimited(file, 4<<20)
		if err != nil || len(data) == 0 {
			return nil
		}
		return data
	}

	loadHTML := func(name string) (cachedHTML, bool, error) {
		file, err := root.Open(name)
		if err != nil {
			return cachedHTML{}, false, nil
		}
		defer file.Close()
		info, err := file.Stat()
		if err != nil || !info.Mode().IsRegular() {
			return cachedHTML{}, false, nil
		}
		cacheMu.RLock()
		entry, hit := htmlCache[name]
		cacheMu.RUnlock()
		if !hit || !entry.modTime.Equal(info.ModTime()) || entry.size != info.Size() {
			body, readErr := security.ReadLimited(file, 4<<20)
			if readErr != nil {
				return cachedHTML{}, false, readErr
			}
			sum := sha256.Sum256(body)
			tag := hex.EncodeToString(sum[:12])
			brBody := loadSidecar(name+".br", info.ModTime())
			gzBody := loadSidecar(name+".gz", info.ModTime())
			if len(gzBody) == 0 && len(body) >= 512 {
				gzBody = gzipBytes(body)
			}
			entry = cachedHTML{
				modTime:      info.ModTime(),
				size:         info.Size(),
				body:         body,
				gzBody:       gzBody,
				brBody:       brBody,
				csp:          staticPolicy(body),
				etag:         `W/"` + tag + `"`,
				etagGz:       `W/"` + tag + `-gz"`,
				etagBr:       `W/"` + tag + `-br"`,
				preloadLinks: extractStylesheetPreloads(body),
			}
			cacheMu.Lock()
			htmlCache[name] = entry
			cacheMu.Unlock()
		}
		return entry, true, nil
	}

	serveNotFound := func(w http.ResponseWriter, r *http.Request, name string) {
		// Never allow a 404 response (for example under /_next/static/) to inherit
		// long-lived immutable cache headers.
		w.Header().Set("Cache-Control", "no-store")
		// Only render the exported 404.html page for frontend HTML/route requests,
		// keeping unknown /api/ paths and missing static assets as plain 404s.
		isNonPagePrefix := name == "/api" || strings.HasPrefix(name, "/api/") ||
			name == "/_next" || strings.HasPrefix(name, "/_next/")
		isRouteRequest := !isNonPagePrefix &&
			(strings.HasSuffix(name, ".html") || !strings.Contains(path.Base(name), "."))
		if isRouteRequest {
			if entry, ok, err := loadHTML("/404.html"); err == nil && ok {
				w.Header().Set("Content-Type", "text/html; charset=utf-8")
				w.Header().Set("Content-Security-Policy", entry.csp)
				w.WriteHeader(http.StatusNotFound)
				if r.Method != http.MethodHead {
					_, _ = w.Write(entry.body)
				}
				return
			}
		}
		http.NotFound(w, r)
	}

	tryServePrecompressed := func(w http.ResponseWriter, r *http.Request, origName string, origMod time.Time, contentType string) bool {
		if r.Method == http.MethodHead || r.Method == http.MethodOptions {
			return false
		}
		if strings.HasSuffix(origName, ".br") || strings.HasSuffix(origName, ".gz") {
			return false
		}
		accept := r.Header.Get("Accept-Encoding")
		candidates := [2]struct {
			enc    string
			suffix string
		}{
			{"br", ".br"},
			{"gzip", ".gz"},
		}
		for _, c := range candidates {
			if !acceptsEncoding(accept, c.enc) {
				continue
			}
			encFile, err := root.Open(origName + c.suffix)
			if err != nil {
				continue
			}
			encInfo, statErr := encFile.Stat()
			if statErr != nil || !encInfo.Mode().IsRegular() || encInfo.Size() == 0 ||
				encInfo.ModTime().Before(origMod.Add(-2*time.Second)) {
				_ = encFile.Close()
				continue
			}
			if contentType != "" {
				w.Header().Set("Content-Type", contentType)
			}
			addVaryHeader(w.Header(), "Accept-Encoding")
			w.Header().Set("Content-Encoding", c.enc)
			w.Header().Set("ETag", weakFileETag(encInfo, c.enc))
			if r.Header.Get("Range") == "" {
				w.Header().Set("Content-Length", strconv.FormatInt(encInfo.Size(), 10))
			}
			http.ServeContent(w, r, origName, encInfo.ModTime(), encFile)
			_ = encFile.Close()
			return true
		}
		return false
	}

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name := path.Clean("/" + r.URL.Path)
		if strings.HasSuffix(r.URL.Path, "/") {
			name = path.Join(name, "index.html")
		}
		if !strings.HasSuffix(name, ".html") {
			file, err := root.Open(name)
			if err != nil {
				serveNotFound(w, r, name)
				return
			}
			info, statErr := file.Stat()
			if statErr != nil {
				_ = file.Close()
				serveNotFound(w, r, name)
				return
			}
			if info.IsDir() {
				_ = file.Close()
				// Next.js static export (trailingSlash: true) exports routes as
				// <dir>/index.html. Allow directories with index.html while blocking
				// directory listings on asset folders like /_next/static.
				indexFile, indexErr := root.Open(path.Join(name, "index.html"))
				if indexErr != nil {
					serveNotFound(w, r, name)
					return
				}
				indexInfo, indexStatErr := indexFile.Stat()
				_ = indexFile.Close()
				if indexStatErr != nil || !indexInfo.Mode().IsRegular() {
					serveNotFound(w, r, name)
					return
				}
				files.ServeHTTP(w, r)
				return
			}
			contentType := staticContentType(name)
			if tryServePrecompressed(w, r, name, info.ModTime(), contentType) {
				_ = file.Close()
				return
			}
			defer file.Close()
			if contentType != "" {
				w.Header().Set("Content-Type", contentType)
				if isCompressibleType(contentType) {
					addVaryHeader(w.Header(), "Accept-Encoding")
				}
			}
			w.Header().Set("ETag", weakFileETag(info, "raw"))
			http.ServeContent(w, r, name, info.ModTime(), file)
			return
		}
		entry, ok, err := loadHTML(name)
		if err != nil {
			http.Error(w, "static page unavailable", http.StatusInternalServerError)
			return
		}
		if !ok {
			serveNotFound(w, r, name)
			return
		}
		w.Header().Set("Content-Security-Policy", entry.csp)
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		addVaryHeader(w.Header(), "Accept-Encoding")
		for _, link := range entry.preloadLinks {
			w.Header().Add("Link", link)
		}
		if r.Method != http.MethodHead {
			accept := r.Header.Get("Accept-Encoding")
			if acceptsEncoding(accept, "br") && len(entry.brBody) > 0 {
				w.Header().Set("Content-Encoding", "br")
				w.Header().Set("ETag", entry.etagBr)
				if r.Header.Get("Range") == "" {
					w.Header().Set("Content-Length", strconv.Itoa(len(entry.brBody)))
				}
				http.ServeContent(w, r, name, entry.modTime, bytes.NewReader(entry.brBody))
				return
			}
			if acceptsEncoding(accept, "gzip") && len(entry.gzBody) > 0 {
				w.Header().Set("Content-Encoding", "gzip")
				w.Header().Set("ETag", entry.etagGz)
				if r.Header.Get("Range") == "" {
					w.Header().Set("Content-Length", strconv.Itoa(len(entry.gzBody)))
				}
				http.ServeContent(w, r, name, entry.modTime, bytes.NewReader(entry.gzBody))
				return
			}
		}
		w.Header().Set("ETag", entry.etag)
		http.ServeContent(w, r, name, entry.modTime, bytes.NewReader(entry.body))
	})
}

func staticContentType(name string) string {
	ext := strings.ToLower(path.Ext(name))
	switch ext {
	case ".js", ".mjs":
		return "application/javascript; charset=utf-8"
	case ".css":
		return "text/css; charset=utf-8"
	case ".svg":
		return "image/svg+xml"
	case ".ico":
		return "image/x-icon"
	case ".json":
		return "application/json; charset=utf-8"
	case ".txt":
		return "text/plain; charset=utf-8"
	default:
		return mime.TypeByExtension(ext)
	}
}

func weakFileETag(info interface {
	Size() int64
	ModTime() time.Time
}, encoding string) string {
	return fmt.Sprintf(`W/"%x-%x-%s"`, info.ModTime().UnixNano(), info.Size(), encoding)
}

func gzipBytes(body []byte) []byte {
	var buf bytes.Buffer
	zw, err := gzip.NewWriterLevel(&buf, gzip.BestCompression)
	if err != nil {
		return nil
	}
	if _, err := zw.Write(body); err != nil {
		_ = zw.Close()
		return nil
	}
	if err := zw.Close(); err != nil {
		return nil
	}
	if buf.Len() >= len(body) {
		return nil
	}
	return buf.Bytes()
}

func extractStylesheetPreloads(body []byte) []string {
	matches := stylesheetHrefRe.FindAllSubmatch(body, 4)
	if len(matches) == 0 {
		return nil
	}
	seen := make(map[string]struct{}, len(matches))
	links := make([]string, 0, len(matches))
	for _, match := range matches {
		href := string(match[1])
		if _, dup := seen[href]; dup {
			continue
		}
		seen[href] = struct{}{}
		links = append(links, "<"+href+">; rel=preload; as=style")
	}
	return links
}

func staticPolicy(body []byte) string {
	sources := []string{"'self'"}
	seen := map[string]bool{}
	for _, match := range inlineScriptPattern.FindAllSubmatch(body, -1) {
		digest := sha256.Sum256(match[1])
		hash := "'sha256-" + base64.StdEncoding.EncodeToString(digest[:]) + "'"
		if !seen[hash] {
			sources = append(sources, hash)
			seen[hash] = true
		}
	}
	return strings.Replace(contentSecurityPolicy, "script-src 'self'", "script-src "+strings.Join(sources, " "), 1)
}
