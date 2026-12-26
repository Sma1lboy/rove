package browser

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/egoist/mygo"
)

const maxFetchBytes = 512 * 1024

type FetchResult struct {
	ID         string            `json:"id"`
	URL        string            `json:"url"`
	Status     int               `json:"status"`
	StatusText string            `json:"statusText"`
	OK         bool              `json:"ok"`
	Headers    map[string]string `json:"headers"`
	Body       string            `json:"body"`
	JSON       any               `json:"json,omitempty"`
	Truncated  bool              `json:"truncated,omitempty"`
}

func (m *manager) cookieFunc() func(rawURL string) ([]*http.Cookie, error) {
	if m.cookieSrc != nil {
		return m.cookieSrc
	}
	sess := m.webSession
	if sess == nil {
		return func(string) ([]*http.Cookie, error) { return nil, nil }
	}
	return func(rawURL string) ([]*http.Cookie, error) {
		list, err := sess.Cookies.List(mygo.CookieFilter{URL: rawURL})
		if err != nil {
			return nil, err
		}
		out := make([]*http.Cookie, 0, len(list))
		for _, c := range list {
			out = append(out, &http.Cookie{Name: c.Name, Value: c.Value, Path: c.Path, Domain: c.Domain, Secure: c.Secure, HttpOnly: c.HTTPOnly})
		}
		return out, nil
	}
}

func applySessionCookies(req *http.Request, cookieFn func(string) ([]*http.Cookie, error)) error {
	req.Header.Del("Cookie")
	if cookieFn == nil {
		return nil
	}
	cookies, err := cookieFn(req.URL.String())
	if err != nil {
		return err
	}
	if len(cookies) == 0 {
		return nil
	}
	parts := make([]string, 0, len(cookies))
	for _, c := range cookies {
		if c == nil || c.Name == "" {
			continue
		}
		parts = append(parts, c.Name+"="+c.Value)
	}
	if len(parts) > 0 {
		req.Header.Set("Cookie", strings.Join(parts, "; "))
	}
	return nil
}

func fetchFromTab(ctx context.Context, id, tabURL, rawURL, method string, headers map[string]string, body *string, cookieFn func(string) ([]*http.Cookie, error)) (FetchResult, error) {
	target, err := resolveURLForFetch(rawURL, tabURL)
	if err != nil {
		return FetchResult{}, err
	}
	if strings.TrimSpace(method) == "" {
		method = http.MethodGet
	}
	method = strings.ToUpper(method)
	cleanHeaders := map[string]string{}
	for k, v := range headers {
		if strings.EqualFold(k, "cookie") {
			continue
		}
		cleanHeaders[k] = v
	}
	client := &http.Client{
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 10 {
				return browserErrorf("BROWSER_ERROR", "stopped after 10 redirects")
			}
			if _, err := resolveURLForFetch(req.URL.String(), ""); err != nil {
				return err
			}
			if req.Header.Get("Cookie") != "" || len(req.Header.Values("Cookie")) > 0 {
				req.Header.Del("Cookie")
			}
			return applySessionCookies(req, cookieFn)
		},
	}
	var reader io.Reader
	if body != nil {
		reader = strings.NewReader(*body)
	}
	req, err := http.NewRequestWithContext(ctx, method, target, reader)
	if err != nil {
		return FetchResult{}, browserErrorf("BROWSER_ERROR", "could not build request: %v", err)
	}
	for k, v := range cleanHeaders {
		req.Header.Set(k, v)
	}
	if err := applySessionCookies(req, cookieFn); err != nil {
		return FetchResult{}, browserErrorf("BROWSER_ERROR", "cookies for %s: %v", target, err)
	}
	resp, err := client.Do(req)
	if err != nil {
		var be *browserErr
		if errors.As(err, &be) {
			return FetchResult{}, be
		}
		return FetchResult{}, browserErrorf("BROWSER_ERROR", "fetch %s: %v", target, err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, maxFetchBytes+1))
	if err != nil {
		return FetchResult{}, browserErrorf("BROWSER_ERROR", "read response: %v", err)
	}
	truncated := len(data) > maxFetchBytes
	if truncated {
		data = data[:maxFetchBytes]
	}
	text := string(data)
	out := FetchResult{
		ID:         id,
		URL:        resp.Request.URL.String(),
		Status:     resp.StatusCode,
		StatusText: strings.TrimSpace(strings.TrimPrefix(resp.Status, strconv.Itoa(resp.StatusCode))),
		OK:         resp.StatusCode >= 200 && resp.StatusCode < 300,
		Headers:    map[string]string{},
		Body:       text,
		Truncated:  truncated,
	}
	for k, vals := range resp.Header {
		out.Headers[strings.ToLower(k)] = strings.Join(vals, ", ")
	}
	if !truncated && strings.Contains(strings.ToLower(out.Headers["content-type"]), "json") {
		var parsed any
		if json.Unmarshal(data, &parsed) == nil {
			out.JSON = parsed
		}
	}
	return out, nil
}
