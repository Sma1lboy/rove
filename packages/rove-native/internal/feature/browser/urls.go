package browser

import (
	"net/url"
	"os"
	"regexp"
	"strings"
	"sync"

	"rove-native/internal/i18n"
)

var (
	bridgeOriginMu     sync.RWMutex
	activeBridgeOrigin string
)

func setBridgeOriginURL(raw string) {
	if origin := canonicalOrigin(raw); origin != "" {
		bridgeOriginMu.Lock()
		activeBridgeOrigin = origin
		bridgeOriginMu.Unlock()
	}
}

func canonicalOrigin(raw string) string {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Host == "" {
		return ""
	}
	scheme := strings.ToLower(u.Scheme)
	switch scheme {
	case "ws":
		scheme = "http"
	case "wss":
		scheme = "https"
	}
	if scheme != "http" && scheme != "https" {
		return ""
	}
	host := strings.ToLower(u.Hostname())
	if host == "" {
		return ""
	}
	switch host {
	case "localhost", "127.0.0.1", "0.0.0.0", "::1", "0:0:0:0:0:0:0:1":
		host = "localhost"
	}
	port := u.Port()
	if (scheme == "http" && port == "80") || (scheme == "https" && port == "443") {
		port = ""
	}
	if strings.Contains(host, ":") {
		host = "[" + host + "]"
	}
	if port != "" {
		host += ":" + port
	}
	return scheme + "://" + host
}

var bareLoopback = regexp.MustCompile(`(?i)^(localhost|127(?:\.\d{1,3}){3}|\[::1\])(?::\d+)?(?:[/?#]|$)`)

func schemeChars(s string) bool {
	if s == "" {
		return false
	}
	for i, r := range s {
		if r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' {
			continue
		}
		if i > 0 && (r >= '0' && r <= '9' || r == '+' || r == '-' || r == '.') {
			continue
		}
		return false
	}
	return true
}

func hasScheme(text string) bool {
	idx := strings.IndexByte(text, ':')
	if idx <= 0 {
		return false
	}
	if !schemeChars(text[:idx]) {
		return false
	}
	rest := text[idx+1:]
	n := 0
	for n < len(rest) && rest[n] >= '0' && rest[n] <= '9' {
		n++
	}
	if n > 0 && (n == len(rest) || strings.ContainsRune("/?#", rune(rest[n]))) {
		return false
	}
	return true
}

func bridgeOrigin() string {
	if origin := canonicalOrigin(os.Getenv("ROVE_NATIVE_URL")); origin != "" {
		return origin
	}
	bridgeOriginMu.RLock()
	defer bridgeOriginMu.RUnlock()
	return activeBridgeOrigin
}

func normalizeURL(input string) (string, string) {
	text := strings.TrimSpace(input)
	if text == "" {
		return "", ""
	}
	if strings.IndexFunc(text, func(r rune) bool { return r == ' ' || r == '\t' || r == '\n' || r == '\r' }) >= 0 {
		return "", "invalid"
	}
	lower := strings.ToLower(text)
	var withScheme string
	switch {
	case strings.HasPrefix(lower, "http://") || strings.HasPrefix(lower, "https://"):
		withScheme = text
	case hasScheme(text):
		return "", "invalid"
	case bareLoopback.MatchString(text):
		withScheme = "http://" + text
	default:
		withScheme = "https://" + strings.TrimPrefix(text, "//")
	}
	u, err := url.Parse(withScheme)
	if err != nil {
		return "", "invalid"
	}
	u.Scheme = strings.ToLower(u.Scheme)
	if u.Scheme != "http" && u.Scheme != "https" {
		return "", "invalid"
	}
	if u.Hostname() == "" {
		return "", "invalid"
	}
	if u.Hostname() == "::1" || u.Hostname() == "[::1]" || u.Hostname() == "0:0:0:0:0:0:0:1" {
		host := "localhost"
		if p := u.Port(); p != "" {
			host += ":" + p
		}
		u.Host = host
	}
	normalized := u.String()
	if b := bridgeOrigin(); b != "" && canonicalOrigin(normalized) == b {
		return "", "self"
	}
	return normalized, ""
}

func urlHost(raw string) string {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		return raw
	}
	return u.Host
}

func normalizeProblem(key string) string {
	switch key {
	case "invalid":
		return i18n.T("browser.invalid")
	case "self":
		return i18n.T("browser.self")
	}
	return ""
}

func urlLabel(raw string) string {
	if raw == "" {
		return ""
	}
	u, err := url.Parse(raw)
	if err != nil {
		return raw
	}
	host := u.Host
	if strings.HasPrefix(u.Hostname(), "127.") || u.Hostname() == "localhost" {
		if u.Port() != "" && (u.Path == "" || u.Path == "/") {
			return ":" + u.Port()
		}
		if u.Port() != "" {
			return ":" + u.Port() + u.Path
		}
	}
	return host
}
