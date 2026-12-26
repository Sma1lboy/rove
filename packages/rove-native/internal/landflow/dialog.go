package landflow

import (
	"errors"
	"sync"
	"sync/atomic"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type Escalation struct {
	Match func(error) bool
	Title func(error) string
	Body  func(error) string
	Label string
	Run   func(error) error
}

type ConfirmSpec struct {
	Key       string
	Title     string
	Body      string
	Label     string
	Danger    bool
	Wait      bool
	OnConfirm func() error
	OnSuccess func()
	Escalate  *Escalation
}

type dialogModel struct {
	open    *ui.Signal[bool]
	busy    *ui.Signal[bool]
	spec    *ui.Signal[ConfirmSpec]
	errText *ui.Signal[string]
	ctx     *ui.Context
	gen     atomic.Uint64
	asking  string
}

var (
	modelsMu sync.Mutex
	models   = map[*state.App]*dialogModel{}
)

func modelFor(app *state.App) *dialogModel {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	if m := models[app]; m != nil {
		return m
	}
	m := &dialogModel{
		open: ui.NewSignal(false), busy: ui.NewSignal(false),
		spec: ui.NewSignalFunc(ConfirmSpec{}, nil), errText: ui.NewSignal(""),
	}
	models[app] = m
	return m
}

func (m *dialogModel) show(spec ConfirmSpec) uint64 {
	gen := m.gen.Add(1)
	m.spec.Set(spec)
	m.errText.Set("")
	m.busy.Set(false)
	m.open.Set(true)
	return gen
}

func (m *dialogModel) shows(gen uint64) bool { return m.gen.Load() == gen }

func Ask(app *state.App, spec ConfirmSpec) {
	modelFor(app).show(spec)
}

func (m *dialogModel) close() {
	m.gen.Add(1)
	m.asking = ""
	m.busy.Set(false)
	m.errText.Set("")
	m.open.Set(false)
}

func (m *dialogModel) toast(msg string, isErr bool, action string, run func()) {
	if m.ctx == nil || msg == "" {
		return
	}
	t := ui.Toast{ID: "landflow", Title: msg, Action: action, OnAction: run}
	if isErr {
		t.Type = "error"
	}
	m.ctx.AddToast(t)
}

func (m *dialogModel) runConfirm(app *state.App) {
	spec := m.spec.Peek()
	if m.busy.Peek() || !m.open.Peek() || spec.OnConfirm == nil {
		return
	}
	gen := m.gen.Load()
	m.busy.Set(true)
	m.errText.Set("")
	go func() {
		err := spec.OnConfirm()
		app.Post(func() {
			var post *postError
			if errors.As(err, &post) {
				m.toast(ErrorText(post.err), true, "", nil)
				err = nil
			}
			if !m.shows(gen) {
				if err != nil {
					m.toast(ErrorText(err), true, "", nil)
				} else if spec.OnSuccess != nil {
					spec.OnSuccess()
				}
				return
			}
			m.busy.Set(false)
			if err == nil {
				m.close()
				if spec.OnSuccess != nil {
					spec.OnSuccess()
				}
				return
			}
			if esc := spec.Escalate; esc != nil && esc.Match != nil && esc.Match(err) {
				next := spec
				next.Label, next.Danger, next.Escalate = esc.Label, true, nil
				next.OnConfirm = func() error { return esc.Run(err) }
				if esc.Title != nil {
					next.Title = esc.Title(err)
				}
				if esc.Body != nil {
					next.Body = esc.Body(err)
				}
				m.spec.Set(next)
				if esc.Body == nil {
					m.errText.Set(ErrorText(err))
				}
				return
			}
			m.errText.Set(ErrorText(err))
		})
	}()
}

type postError struct{ err error }

func (e *postError) Error() string { return e.err.Error() }

func (e *postError) Unwrap() error { return e.err }

func Dialogs(app *state.App) {
	m := modelFor(app)
	m.ctx = ui.Current()
	sz := theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
	ui.Dialog(m.open, func(panel ui.Element) {
		panel.Key("landflow-dialog").Label(func() string { return m.spec.Get().Title }).Style(
			s.Width(460), s.MaxWidth(s.Percent(100)), s.Padding(20), s.Gap(14), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		panel.OverlayShortcut(0, ui.KeyEscape, func() { m.close() })
		panel.Children(func() {
			ui.Text(func() string { return m.spec.Get().Title }).Style(
				s.FontSize(sz.Title), s.FontWeight(s.Semibold), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Text(func() string { return m.spec.Get().Body }).Style(
				s.FontSize(sz.Body), s.Wrap(true), s.LineHeight(1.5),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			ui.Show(func() bool { return m.errText.Get() != "" }, func() {
				ui.Text(func() string { return m.errText.Get() }).Key("landflow-error").Style(
					s.FontSize(sz.Meta), s.Wrap(true), s.LineHeight(1.4),
					s.TextColor(func() s.Color { return app.Palette.Get().Error }),
				)
			}, func() {})
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Justify(s.End)).Children(func() {
				ui.Button(func() string { return i18n.T("worktrees.cancel") }).
					Key("landflow-cancel").OnClick(func() { m.close() }).Style(
					s.Height(30), s.Padding(0, 12), s.Radius(8),
					s.FontSize(sz.Meta), s.FontWeight(s.Medium),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					s.Background(func() s.Color { return app.Palette.Get().Paper }),
					s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				)
				ui.Show(func() bool { return !m.spec.Get().Wait }, func() {
					confirm := ui.Button(func() string { return m.spec.Get().Label }).
						Key("landflow-confirm").Label(func() string { return m.spec.Get().Label }).
						OnClick(func() { m.runConfirm(app) })
					confirm.Disabled(func() bool { return m.busy.Get() })
					confirm.AutoFocus()
					confirm.Style(
						s.Height(30), s.Padding(0, 14), s.Radius(8),
						s.FontSize(sz.Meta), s.FontWeight(s.Medium),
						s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
						s.Background(func() s.Color {
							if m.spec.Get().Danger {
								return app.Palette.Get().Error
							}
							return app.Palette.Get().Accent
						}),
					)
				}, func() {})
			})
		})
	})
}
