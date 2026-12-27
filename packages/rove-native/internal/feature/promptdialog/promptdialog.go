package promptdialog

import (
	"context"
	"sync"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type stateData struct {
	open  *ui.Signal[bool]
	value *ui.Signal[string]
	busy  *ui.Signal[bool]
	err   *ui.Signal[string]
	seen  string
}

var states sync.Map

func stateFor(app *state.App) *stateData {
	if v, ok := states.Load(app); ok {
		return v.(*stateData)
	}
	st := &stateData{
		open:  ui.NewSignal(false),
		value: ui.NewSignal(""),
		busy:  ui.NewSignal(false),
		err:   ui.NewSignal(""),
	}
	actual, _ := states.LoadOrStore(app, st)
	return actual.(*stateData)
}

func Dialog(app *state.App) {
	st := stateFor(app)
	ui.WatchFunc(func() *state.PromptPush { return app.Prompt.Get() }, func(p, _ *state.PromptPush) {
		if p == nil {
			st.open.Set(false)
			return
		}
		if p.PromptID != st.seen {
			st.seen = p.PromptID
			st.value.Set(p.Initial)
		}
		st.err.Set("")
		st.busy.Set(false)
		st.open.Set(true)
	}, func(a, b *state.PromptPush) bool { return a == b })
	// Any close without an answer (a click outside included) still replies, or
	// the pending prompt would block every later one.
	ui.Watch(st.open.Get, func(open, was bool) {
		p := app.Prompt.Peek()
		if open || !was || p == nil {
			return
		}
		if st.busy.Peek() {
			st.open.Set(true)
			return
		}
		cancel(app, st, p)
	})
	kit.Dialog(st.open, func(panel ui.Element) {
		p := app.Prompt.Peek()
		if p == nil {
			return
		}
		panel.Key("prompt-dialog").Label(p.Title).Style(
			s.Width(440), s.MaxWidth(s.Percent(92)), s.Padding(20), s.Gap(14), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		reply := func(value string) {
			if st.busy.Peek() {
				return
			}
			st.busy.Set(true)
			st.err.Set("")
			go func() {
				err := send(app, map[string]any{"promptId": p.PromptID, "value": value})
				app.Post(func() {
					st.busy.Set(false)
					if err != nil {
						st.err.Set(apiMessage(err))
						return
					}
					app.Prompt.Set(nil)
					st.open.Set(false)
				})
			}()
		}
		panel.OverlayShortcut(0, ui.KeyEscape, func() {
			if !st.busy.Peek() {
				cancel(app, st, p)
			}
		})
		panel.Children(func() {
			ui.Text(p.Title).Style(
				s.FontSize(16), s.FontWeight(s.Semibold), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			input := ui.TextInput(st.value)
			input.Key("prompt-input").
				Label(func() string { return i18n.T("prompt.input") }).
				Placeholder(func() string { return p.Placeholder }).
				Style(
					s.Width(s.Fill), s.Height(36), s.Padding(0, 10), s.Radius(8),
					s.FontSize(13),
					s.Background(func() s.Color { return app.Palette.Get().Paper }),
					s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			input.OnChange(func() {
				if st.err.Peek() != "" {
					st.err.Set("")
				}
			})
			input.OnTextKey(func(k ui.TextKey) bool {
				if k.Key == ui.KeyEnter && k.Mods == 0 {
					reply(st.value.Peek())
					return true
				}
				return false
			})
			input.Focus()
			ui.Show(func() bool { return st.err.Get() != "" }, func() {
				ui.Text(func() string { return st.err.Get() }).Key("prompt-error").Style(
					s.FontSize(12), s.LineHeight(1.4), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Error }),
				)
			}, func() {})
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Justify(s.End), s.Align(s.Center)).Children(func() {
				ui.Button(func() string { return i18n.T("prompt.cancel") }).Key("prompt-cancel").
					Label(func() string { return i18n.T("prompt.cancel") }).
					Disabled(func() bool { return st.busy.Get() }).
					OnClick(func() { cancel(app, st, p) }).
					Style(
						s.Height(30), s.Padding(0, 12), s.Radius(8), s.FontSize(13),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						s.Background(func() s.Color { return app.Palette.Get().Paper }),
						s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
					)
				ui.Button(func() string {
					if st.busy.Get() {
						return i18n.T("prompt.sending")
					}
					return i18n.T("prompt.submit")
				}).Key("prompt-submit").
					Label(func() string { return i18n.T("prompt.submit") }).
					Disabled(func() bool { return st.busy.Get() }).
					OnClick(func() { reply(st.value.Peek()) }).
					Style(
						s.Height(30), s.Padding(0, 14), s.Radius(8), s.FontSize(13), s.FontWeight(s.Medium),
						s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
						s.Background(func() s.Color { return app.Palette.Get().Accent }),
					)
			})
		})
	})
}

// cancel closes at once and replies in the background.
func cancel(app *state.App, st *stateData, p *state.PromptPush) {
	app.Prompt.Set(nil)
	st.open.Set(false)
	go func() { _ = send(app, map[string]any{"promptId": p.PromptID}) }()
}

func send(app *state.App, args map[string]any) error {
	ctx, done := context.WithTimeout(context.Background(), 20*time.Second)
	defer done()
	return app.Client.Request(ctx, "ui.promptReply", args, nil)
}

func apiMessage(err error) string {
	if api, ok := err.(*bridge.APIError); ok && api.Message != "" {
		return api.Message
	}
	return err.Error()
}
