package spaces

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"rove-native/internal/state"
)

const callTimeout = 20 * time.Second

type SpaceInfo struct {
	Space   string          `json:"space"`
	Title   string          `json:"title"`
	Icon    json.RawMessage `json:"icon"`
	Version int             `json:"version"`
	Good    int             `json:"good"`
	Shared  bool            `json:"shared"`
	Error   string          `json:"error"`
}

type SpaceBy struct {
	Kind string `json:"kind"`
	ID   string `json:"id"`
	Name string `json:"name"`
}

type SpaceRow struct {
	Key   string          `json:"key"`
	Value json.RawMessage `json:"value"`
	Rev   int             `json:"rev"`
	By    SpaceBy         `json:"by"`
	At    int64           `json:"at"`
}

type SpaceChange struct {
	Key     string          `json:"key"`
	Value   json.RawMessage `json:"value,omitempty"`
	Removed bool            `json:"removed,omitempty"`
	Rev     int             `json:"rev"`
	By      SpaceBy         `json:"by"`
	At      int64           `json:"at"`
}

type SpaceSession struct {
	ID      string          `json:"id"`
	Title   string          `json:"title"`
	Status  string          `json:"status"`
	Working bool            `json:"working"`
	PR      json.RawMessage `json:"pr,omitempty"`
}

type SpaceRun struct {
	ID      string  `json:"id"`
	Job     string  `json:"job"`
	By      SpaceBy `json:"by"`
	State   string  `json:"state"`
	Session string  `json:"session,omitempty"`
	Error   string  `json:"error,omitempty"`
	At      int64   `json:"at"`
}

type SpaceJobView struct {
	ID      string          `json:"id"`
	Label   string          `json:"label"`
	Params  json.RawMessage `json:"params"`
	Allowed bool            `json:"allowed"`
}

type SpaceVersion struct {
	Version int   `json:"version"`
	At      int64 `json:"at"`
	Good    bool  `json:"good"`
	Rev     *int  `json:"rev"`
}

type SpaceLink struct {
	ID        string `json:"id"`
	Space     string `json:"space"`
	Role      string `json:"role"`
	CreatedAt int64  `json:"createdAt"`
	OpenedAt  *int64 `json:"openedAt"`
}

type SpaceFile struct {
	Size   int64  `json:"size"`
	Base64 string `json:"base64"`
}

func callSpace(app *state.App, op string, args any, out any) error {
	ctx, cancel := context.WithTimeout(context.Background(), callTimeout)
	defer cancel()
	return app.Client.Request(ctx, op, args, out)
}

func spaceErrorText(err error) string {
	if err == nil {
		return ""
	}
	var api interface{ Error() string }
	if errors.As(err, &api) {
		msg := api.Error()
		if i := strings.Index(msg, ": "); i >= 0 {
			msg = msg[i+2:]
		}
		if msg != "" {
			return msg
		}
	}
	return err.Error()
}

func openSpace(app *state.App, space string, since *int) (json.RawMessage, error) {
	args := map[string]any{"space": space}
	if since != nil {
		args["since"] = *since
	}
	var raw json.RawMessage
	err := callSpace(app, "space.open", args, &raw)
	return raw, err
}

func spaceFile(app *state.App, space string, version int, path string) ([]byte, error) {
	var reply SpaceFile
	err := callSpace(app, "space.file", map[string]any{"space": space, "version": version, "path": path}, &reply)
	if err != nil {
		return nil, err
	}
	data, derr := base64.StdEncoding.DecodeString(reply.Base64)
	if derr != nil {
		return nil, derr
	}
	return data, nil
}

func spaceWrite(app *state.App, space string, writes []map[string]any) (int, []SpaceChange, error) {
	var reply struct {
		Rev     int           `json:"rev"`
		Changes []SpaceChange `json:"changes"`
	}
	err := callSpace(app, "space.write", map[string]any{"space": space, "writes": writes}, &reply)
	return reply.Rev, reply.Changes, err
}

func spaceRun(app *state.App, space, job string, params map[string]any, confirmed bool) (json.RawMessage, error) {
	args := map[string]any{"space": space, "job": job, "params": params}
	if confirmed {
		args["confirmed"] = true
	}
	var raw json.RawMessage
	err := callSpace(app, "space.run", args, &raw)
	return raw, err
}

func spaceReport(app *state.App, space string, version int, ok bool, errs []string) {
	if errs == nil {
		errs = []string{}
	}
	_ = callSpace(app, "space.report", map[string]any{
		"space": space, "version": version, "ok": ok, "errors": errs,
	}, nil)
}

func spaceVersions(app *state.App, space string) ([]SpaceVersion, error) {
	var reply struct {
		Versions []SpaceVersion `json:"versions"`
	}
	err := callSpace(app, "space.versions", map[string]any{"space": space}, &reply)
	return reply.Versions, err
}

func spaceRestore(app *state.App, space string, version int, data bool) error {
	return callSpace(app, "space.restore", map[string]any{"space": space, "version": version, "data": data}, nil)
}

func spaceClearShared(app *state.App, space, to string) error {
	return callSpace(app, "space.clearShared", map[string]any{"space": space, "to": to}, nil)
}

func spaceAllow(app *state.App, space, job string, allowed bool) error {
	return callSpace(app, "space.allow", map[string]any{"space": space, "job": job, "allowed": allowed}, nil)
}

func spaceShare(app *state.App, space, role string) (SpaceLink, string, error) {
	var reply struct {
		Link SpaceLink `json:"link"`
		URL  string    `json:"url"`
	}
	err := callSpace(app, "space.share", map[string]any{"space": space, "role": role}, &reply)
	return reply.Link, reply.URL, err
}

func spaceUnshare(app *state.App, space, role string) error {
	return callSpace(app, "space.unshare", map[string]any{"space": space, "role": role}, nil)
}

func spaceLinks(app *state.App, space string) ([]SpaceLink, error) {
	var reply struct {
		Links []SpaceLink `json:"links"`
	}
	err := callSpace(app, "space.links.list", map[string]any{"space": space}, &reply)
	return reply.Links, err
}
