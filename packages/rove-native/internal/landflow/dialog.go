package landflow

import (
	"errors"
	"rove-native/internal/kit"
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

	// Second is another way to go ahead, beside the confirm button.
	Second         string
	OnSecond       func() error
	SecondEscalate *Escalation
}

func (spec ConfirmSpec) errorText(err error) string {
	if spec.Key == "land" {
		return ErrorText(err)
	}
	return kit.ErrorText(err)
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
	kind := ""
	if isErr {
		kind = "error"
	}
	if action != "" {
		kit.ToastAction(m.ctx, kind, msg, action, run)
		return
	}
	kit.Toast(m.ctx, kind, msg)
}

func (m *dialogModel) runConfirm(app *state.App, second bool) {
	spec := m.spec.Peek()
	if second {
		spec.OnConfirm, spec.Escalate = spec.OnSecond, spec.SecondEscalate
	}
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
				m.toast(kit.ErrorText(post.err), true, "", nil)
				err = nil
			}
			if !m.shows(gen) {
				if err != nil {
					m.toast(spec.errorText(err), true, "", nil)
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
				next.Label, next.Danger, next.Escalate, next.Second = esc.Label, true, nil, ""
				next.OnConfirm = func() error { return esc.Run(err) }
				if esc.Title != nil {
					next.Title = esc.Title(err)
				}
				if esc.Body != nil {
					next.Body = esc.Body(err)
				}
				m.spec.Set(next)
				if esc.Body == nil {
					m.errText.Set(spec.errorText(err))
				}
				return
			}
			m.errText.Set(spec.errorText(err))
		})
	}()
}

type postError struct{ err error }

func (e *postError) Error() string { return e.err.Error() }

func (e *postError) Unwrap() error { return e.err }

// HeldEnter swallows a key repeat on a confirm button, so an Enter still held
// from the step before cannot also press the one that takes its place.
func HeldEnter(k ui.KeyEvent) bool { return k.Repeat && k.Key == ui.KeyEnter }

func Dialogs(app *state.App) {
	m := modelFor(app)
	m.ctx = ui.Current()
	sz := theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
	ui.Dialog(m.open, func(panel ui.Element) {
		panel.Key("landflow-dialog").Label(func() string { return m.spec.Get().Title }).Style(kit.Panel(app, 460))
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
				kit.Button(app, kit.ButtonProps{Key: "landflow-cancel", Label: func() string { return i18n.T("worktrees.cancel") }, OnClick: func() { m.close() }})
				ui.Show(func() bool { return m.spec.Get().Second != "" }, func() {
					kit.Button(app, kit.ButtonProps{
						Key: "landflow-second", Tone: kit.DangerQuiet,
						Label:    func() string { return m.spec.Get().Second },
						Disabled: func() bool { return m.busy.Get() },
						OnClick:  func() { m.runConfirm(app, true) },
					})
				}, func() {})
				ui.Show(func() bool { return !m.spec.Get().Wait }, func() {
					ui.Dynamic(func() {
						tone := kit.Primary
						if m.spec.Get().Danger {
							tone = kit.Danger
						}
						kit.Button(app, kit.ButtonProps{
							Key: "landflow-confirm", Tone: tone,
							Label:    func() string { return m.spec.Get().Label },
							Disabled: func() bool { return m.busy.Get() },
							OnClick:  func() { m.runConfirm(app, false) },
						}).AutoFocus().OnKey(HeldEnter)
					})
				}, func() {})
			})
		})
	})
}
