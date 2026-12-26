package widgets

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"rove-native/internal/state"
)

const callTimeout = 20 * time.Second

type WidgetAsk struct {
	Name  string `json:"name"`
	Label string `json:"label"`
}

type WidgetColors struct {
	Background string `json:"background"`
	Text       string `json:"text"`
	Accent     string `json:"accent"`
}

type WidgetFace struct {
	Layouts map[string]json.RawMessage `json:"layouts"`
	Values  map[string]json.RawMessage `json:"values"`
	Colors  *WidgetColors              `json:"colors,omitempty"`
}

type WidgetRow struct {
	Widget    string      `json:"widget"`
	Mod       string      `json:"mod"`
	Title     string      `json:"title"`
	Scope     string      `json:"scope"`
	State     string      `json:"state"`
	ID        string      `json:"id,omitempty"`
	Ask       []WidgetAsk `json:"ask"`
	Allowed   []string    `json:"allowed"`
	LockOn    bool        `json:"lockOn"`
	At        *int64      `json:"at,omitempty"`
	ExpiresAt *int64      `json:"expiresAt,omitempty"`
	Error     string      `json:"error,omitempty"`
	Home      *WidgetFace `json:"home,omitempty"`
	Lock      *WidgetFace `json:"lock,omitempty"`
}

func callWidgets(app *state.App, op string, args any, out any) error {
	ctx, cancel := context.WithTimeout(context.Background(), callTimeout)
	defer cancel()
	return app.Client.Request(ctx, op, args, out)
}

func widgetErrorText(err error) string {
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
