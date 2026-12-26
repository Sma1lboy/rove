package widgets

import (
	"context"
	"encoding/json"
	"time"

	"rove-native/internal/state"
)

const callTimeout = 20 * time.Second

type widgetColors struct {
	Background string `json:"background"`
	Text       string `json:"text"`
	Accent     string `json:"accent"`
}

type widgetFace struct {
	Layouts map[string]json.RawMessage `json:"layouts"`
	Values  map[string]json.RawMessage `json:"values"`
	Colors  *widgetColors              `json:"colors,omitempty"`
}

// The phone-only fields of a row (state, ask, lockOn, scope) are not decoded:
// their toggles exist only inside the iPhone app.
type widgetRow struct {
	Widget    string      `json:"widget"`
	Mod       string      `json:"mod"`
	Title     string      `json:"title"`
	At        *int64      `json:"at,omitempty"`
	ExpiresAt *int64      `json:"expiresAt,omitempty"`
	Error     string      `json:"error,omitempty"`
	Home      *widgetFace `json:"home,omitempty"`
	Lock      *widgetFace `json:"lock,omitempty"`
}

type payload struct {
	Widgets []widgetRow `json:"widgets"`
}

func callWidgets(app *state.App, op string, args any, out any) error {
	ctx, cancel := context.WithTimeout(context.Background(), callTimeout)
	defer cancel()
	return app.Client.Request(ctx, op, args, out)
}
