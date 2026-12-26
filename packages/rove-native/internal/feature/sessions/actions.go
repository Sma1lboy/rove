package sessions

import (
	"context"
	"errors"
	"maps"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type actions struct {
	app       *state.App
	collapsed *ui.Signal[map[string]bool]
}

var (
	windows sync.Map
	texts   sync.Map
)

func textFor(app *state.App) *textState {
	if v, ok := texts.Load(app); ok {
		return v.(*textState)
	}
	v, _ := texts.LoadOrStore(app, &textState{
		open: ui.NewSignal(false), req: ui.NewSignal[*textReq](nil), value: ui.NewSignal(""),
		busy: ui.NewSignal(false), err: ui.NewSignal(""),
	})
	return v.(*textState)
}

func askText(app *state.App, req textReq) {
	d := textFor(app)
	d.req.Set(&req)
	d.value.Set(req.initial)
	d.busy.Set(false)
	d.err.Set("")
	d.open.Set(true)
}

// Dialogs mounts the confirm and text dialogs; the shell keeps it mounted while the sidebar is folded.
func Dialogs(app *state.App) {
	if c := ui.Current(); c != nil {
		windows.Store(app, c)
	}
	textDialog(app)
	notesDialog(app)
	confirmDialog(app)
}

func toastWith(app *state.App, t ui.Toast) {
	if v, ok := windows.Load(app); ok {
		v.(*ui.Context).AddToast(t)
	}
}

func toast(app *state.App, kind, text string) {
	toastWith(app, ui.Toast{ID: "sessions-" + text, Type: kind, Title: text})
}

func fill(key string, kv ...string) string {
	text := i18n.Peek(key)
	for i := 0; i+1 < len(kv); i += 2 {
		text = strings.ReplaceAll(text, "{"+kv[i]+"}", kv[i+1])
	}
	return text
}

func errorText(err error) string {
	var api *bridge.APIError
	if errors.As(err, &api) {
		if api.Code == "NOT_CONNECTED" {
			return i18n.Peek("sessions.notConnected")
		}
		if api.Message != "" {
			return api.Message
		}
	}
	return err.Error()
}

func errorCode(err error) string {
	var api *bridge.APIError
	if errors.As(err, &api) {
		return api.Code
	}
	return ""
}

func call(app *state.App, timeout time.Duration, op string, args map[string]any, out any) error {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	return app.Client.Request(ctx, op, args, out)
}

// send fires one request and toasts its failure. It never retries.
func send(app *state.App, op string, args map[string]any) {
	go func() {
		if err := call(app, 20*time.Second, op, args, nil); err != nil {
			app.Post(func() { toast(app, "error", errorText(err)) })
		}
	}()
}

func setFold(collapsed *ui.Signal[map[string]bool], id string, folded bool) {
	collapsed.Update(func(m map[string]bool) map[string]bool {
		next := maps.Clone(m)
		if next == nil {
			next = map[string]bool{}
		}
		key := FoldKey(id)
		if folded {
			next[key] = true
		} else {
			delete(next, key)
		}
		return next
	})
}

func toggleFold(collapsed *ui.Signal[map[string]bool], id string) {
	setFold(collapsed, id, !collapsed.Peek()[FoldKey(id)])
}
