package spaces

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/editorui"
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

func callSpace(app *state.App, op string, args any, out any) error {
	ctx, cancel := context.WithTimeout(context.Background(), callTimeout)
	defer cancel()
	return app.Client.Request(ctx, op, args, out)
}

func errText(err error) string { return editorui.ErrorDetail(err) }

func errCode(err error) string {
	var api *bridge.APIError
	if errors.As(err, &api) {
		return api.Code
	}
	return ""
}

var spaceErrorCodes = map[string]bool{
	"SPACE_NOT_FOUND": true, "SPACE_FORBIDDEN": true, "SPACE_CONFLICT": true, "SPACE_BAD_WRITE": true,
	"SPACE_FULL": true, "SPACE_SLOW_DOWN": true, "SPACE_BAD_PARAMS": true, "SPACE_RUNS_WAITING": true,
	"SPACE_LINK_OPEN": true, "SPACE_NO_COPY": true, "SPACE_NO_VERSION": true, "SPACE_NO_WEB": true,
}

func saidBySpace(err error) bool { return spaceErrorCodes[errCode(err)] }

func spaceFile(app *state.App, space string, version int, path string) ([]byte, int64, error) {
	var reply struct {
		Size   int64  `json:"size"`
		Base64 string `json:"base64"`
	}
	if err := callSpace(app, "space.file", map[string]any{"space": space, "version": version, "path": path}, &reply); err != nil {
		return nil, 0, err
	}
	data, err := base64.StdEncoding.DecodeString(reply.Base64)
	return data, reply.Size, err
}

func spaceReport(app *state.App, space string, version int, ok bool, errs []string) {
	if errs == nil {
		errs = []string{}
	}
	go func() {
		_ = callSpace(app, "space.report", map[string]any{"space": space, "version": version, "ok": ok, "errors": errs}, nil)
	}()
}
