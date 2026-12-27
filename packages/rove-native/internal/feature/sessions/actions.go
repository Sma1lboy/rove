package sessions

import (
	"maps"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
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

// window is the context Dialogs mounted in, nil before it has.
func window(app *state.App) *ui.Context {
	v, _ := windows.Load(app)
	c, _ := v.(*ui.Context)
	return c
}

func toast(app *state.App, kind, text string) { kit.Toast(window(app), kind, text) }

func fill(key string, kv ...string) string {
	text := i18n.Peek(key)
	for i := 0; i+1 < len(kv); i += 2 {
		text = strings.ReplaceAll(text, "{"+kv[i]+"}", kv[i+1])
	}
	return text
}

// send fires one request and toasts its failure. It never retries.
func send(app *state.App, op string, args map[string]any) {
	kit.Go(app, 20*time.Second, op, args, func(_ any, err error) {
		if err != nil {
			toast(app, "error", kit.ErrorText(err))
		}
	})
}

// setFold records both answers: an unrecorded session folds itself once it has more than autoFoldChildren.
func setFold(collapsed *ui.Signal[map[string]bool], id string, folded bool) {
	collapsed.Update(func(m map[string]bool) map[string]bool {
		next := maps.Clone(m)
		if next == nil {
			next = map[string]bool{}
		}
		next[FoldKey(id)] = folded
		return next
	})
}
