package bridge

import (
	"errors"
	"net/url"
	"strings"
)

const defaultURL = "http://127.0.0.1:7878"

type Config struct {
	URL   string
	Token string
}

func ConfigFromEnv(getenv func(string) string) (Config, error) {
	raw := strings.TrimSpace(getenv("ROVE_NATIVE_URL"))
	if raw == "" {
		raw = defaultURL
	}
	return ParseConfig(raw, strings.TrimSpace(getenv("ROVE_NATIVE_TOKEN")))
}

func ParseConfig(raw, token string) (Config, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return Config{}, errors.New("bridge: url is not valid")
	}
	if u.Fragment != "" {
		values, err := url.ParseQuery(u.Fragment)
		if err != nil {
			return Config{}, errors.New("bridge: url fragment is not valid")
		}
		if t := values.Get("token"); t != "" && token == "" {
			token = t
		}
		u.Fragment = ""
	}
	q := u.Query()
	if t := q.Get("token"); t != "" {
		if token == "" {
			token = t
		}
		q.Del("token")
		u.RawQuery = q.Encode()
	}
	switch u.Scheme {
	case "http":
		u.Scheme = "ws"
	case "https":
		u.Scheme = "wss"
	case "ws", "wss":
	default:
		return Config{}, errors.New("bridge: url scheme must be http, https, ws or wss")
	}
	if u.Host == "" {
		return Config{}, errors.New("bridge: url has no host")
	}
	if u.Path == "" || u.Path == "/" {
		u.Path = "/ws"
	}
	return Config{URL: u.String(), Token: token}, nil
}
