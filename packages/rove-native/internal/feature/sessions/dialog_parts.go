package sessions

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

type buttonTone int

const (
	toneNeutral buttonTone = iota
	tonePrimary
	toneDanger
)

func dialogPanel(app *state.App, panel ui.Element, title func() string) {
	panel.Label(title).Style(
		s.Width(440), s.MaxWidth(s.Percent(100)), s.Padding(24), s.Gap(16), s.Radius(12),
		s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	)
}

func dialogHead(app *state.App, key string, title func() string, close func()) {
	ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
		ui.Text(title).Style(
			s.FontSize(sessionType(app).Display()), s.FontWeight(s.Semibold), s.Grow(1), s.MinWidth(0), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		closeButton(app, key, func() string { return i18n.T("sessions.close") }, close)
	})
}

func dialogError(app *state.App, err *ui.Signal[string]) {
	ui.Show(func() bool { return err.Get() != "" }, func() {
		ui.Text(func() string { return err.Get() }).Role(ui.RoleAlert).Style(
			s.FontSize(sessionType(app).Meta()), s.Wrap(true), s.Width(s.Fill),
			s.TextColor(func() s.Color { return app.Palette.Get().Error }),
		)
	}, func() {})
}

func dialogButton(app *state.App, key, label string, tone buttonTone, disabled func() bool, onClick func()) {
	b := ui.Button(label).Key(key).OnClick(onClick)
	if disabled != nil {
		b.Disabled(disabled)
	}
	b.Style(
		s.Height(32), s.Padding(0, 16), s.Radius(8), s.FontSize(sessionType(app).Meta()), s.FontWeight(s.Medium),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			switch tone {
			case tonePrimary:
				return p.Accent
			case toneDanger:
				return p.Error
			}
			return p.Inset
		}),
		s.TextColor(func() s.Color {
			if tone == toneNeutral {
				return app.Palette.Get().Ink
			}
			return app.Palette.Get().Paper
		}),
		s.BorderWidth(1), s.BorderColor(func() s.Color {
			p := app.Palette.Get()
			switch tone {
			case tonePrimary:
				return p.Accent
			case toneDanger:
				return p.Error
			}
			return p.Line
		}),
	)
}

type textReq struct {
	title    string
	initial  string
	submit   string
	required bool
	run      func(value string) error
}

type textState struct {
	open  *ui.Signal[bool]
	req   *ui.Signal[*textReq]
	value *ui.Signal[string]
	busy  *ui.Signal[bool]
	err   *ui.Signal[string]
}

func (d *textState) send(app *state.App) {
	req := d.req.Peek()
	value := strings.TrimSpace(d.value.Peek())
	if req == nil || d.busy.Peek() || (req.required && value == "") {
		return
	}
	d.busy.Set(true)
	d.err.Set("")
	go func() {
		err := req.run(value)
		app.Post(func() {
			current := d.req.Peek() == req && d.open.Peek()
			if err == nil {
				if current {
					d.open.Set(false)
				}
				return
			}
			if !current {
				toast(app, "error", errorText(err))
				return
			}
			d.busy.Set(false)
			d.err.Set(errorText(err))
		})
	}()
}

func textDialog(app *state.App) {
	d := textFor(app)
	ui.Dialog(d.open, func(panel ui.Element) {
		title := func() string {
			if r := d.req.Get(); r != nil {
				return r.title
			}
			return ""
		}
		dialogPanel(app, panel, title)
		dialogHead(app, "rename-close", title, func() { d.open.Set(false) })
		input := ui.TextInput(d.value)
		input.MaxLength(200).
			ReadOnly(func() bool { return d.busy.Get() }).
			OnChange(func() {
				if d.err.Peek() != "" {
					d.err.Set("")
				}
			}).
			OnSubmit(func() { d.send(app) }).
			Style(
				s.Width(s.Fill), s.Height(32), s.Padding(0, 12), s.Radius(8),
				s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				s.Focused(s.BorderColor(s.Palette.Focus)),
				s.Background(func() s.Color { return app.Palette.Get().Inset }),
				s.FontSize(sessionType(app).Body()), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		input.Label(title).Key("rename-input")
		input.Focus()
		dialogError(app, d.err)
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.End), s.Gap(8), s.Align(s.Center)).Children(func() {
			dialogButton(app, "rename-cancel", i18n.T("sessions.cancel"), toneNeutral, nil, func() { d.open.Set(false) })
			ui.Dynamic(func() {
				r := d.req.Get()
				if r == nil {
					return
				}
				dialogButton(app, "rename-save", r.submit, tonePrimary, func() bool {
					return d.busy.Get() || (r.required && strings.TrimSpace(d.value.Get()) == "")
				}, func() { d.send(app) })
			})
		})
	})
}

func closeButton(app *state.App, key string, label func() string, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return roundBox(28, hoverFill(app, hovered)).OnHover(hovered.Set).OnClick(onClick).
		Key(key).Role(ui.RoleButton).Label(label).Tooltip(label).Children(func() {
		icons.Icon("close").Style(
			s.Width(16), s.Height(16),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if hovered.Get() {
					return p.Ink
				}
				return p.Subtle
			}),
		)
	})
}

func hoverFill(app *state.App, hovered *ui.Signal[bool]) func() s.Color {
	return func() s.Color {
		if hovered.Get() {
			return app.Palette.Get().Hover
		}
		return s.Transparent
	}
}

// roundBox is the frame of a round icon button.
func roundBox(size float32, fill func() s.Color) ui.Element {
	return ui.Box().Style(
		s.Width(size), s.Height(size), s.Radius(999), s.Align(s.Center), s.Justify(s.Center),
		s.Cursor(s.CursorPointer), s.Background(fill),
	)
}
