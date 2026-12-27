package archiveflow

import (
	"sync"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type Spec struct {
	Title, Body, Label string
	Secondary          string
	Danger             bool
	Run                func(secondary bool) error
	Escalate           func(err error, secondary bool) *Spec
	ErrText            func(error) string
	Done               func()
}

type dialogModel struct {
	open   *ui.Signal[bool]
	rev    *ui.Signal[int]
	spec   Spec
	busy   bool
	locked bool
	errTxt string
}

type inflight struct {
	app *state.App
	id  string
}

var (
	modelsMu sync.Mutex
	models   = map[*state.App]*dialogModel{}
	pending  = map[inflight]bool{}
)

func modelFor(app *state.App) *dialogModel {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	m := models[app]
	if m == nil {
		m = &dialogModel{open: ui.NewSignal(false), rev: ui.NewSignal(0)}
		models[app] = m
	}
	return m
}

func failed(key string, err error) string {
	if kit.ErrorCode(err) == "MACHINE_NO_ANSWER" {
		return ErrorText(err)
	}
	return fill(key, "error", ErrorText(err))
}

func ErrorText(err error) string {
	if kit.Uncertain(err) {
		return i18n.Peek("archive.unknown")
	}
	return kit.ErrorText(err)
}

func (m *dialogModel) bump() { m.rev.Set(m.rev.Peek() + 1) }

func Confirm(app *state.App, spec Spec) {
	m := modelFor(app)
	if m.open.Peek() || m.busy {
		return
	}
	m.spec, m.locked, m.errTxt = spec, false, ""
	m.bump()
	m.open.Set(true)
}

func (m *dialogModel) run(app *state.App, secondary bool) {
	if m.busy || m.locked || !m.open.Peek() {
		return
	}
	spec := m.spec
	m.busy, m.errTxt = true, ""
	m.bump()
	go func() {
		err := spec.Run(secondary)
		app.Post(func() {
			m.busy = false
			defer m.bump()
			if err == nil {
				m.open.Set(false)
				if spec.Done != nil {
					spec.Done()
				}
				return
			}
			text := ErrorText(err)
			if spec.ErrText != nil && !kit.Uncertain(err) {
				text = spec.ErrText(err)
			}
			if !m.open.Peek() {
				kit.Toast(ui.Current(), "error", text)
				return
			}
			if spec.Escalate != nil {
				if next := spec.Escalate(err, secondary); next != nil {
					m.spec = *next
					return
				}
			}
			m.errTxt, m.locked = text, kit.Uncertain(err)
		})
	}()
}

func Dialogs(app *state.App) {
	m := modelFor(app)
	sz := kit.Type(app)
	get := func() Spec { m.rev.Get(); return m.spec }
	ink := func() s.Color { return app.Palette.Get().Ink }
	stopped := func() bool { m.rev.Get(); return m.busy || m.locked }
	kit.Dialog(m.open, func(panel ui.Element) {
		panel.Key("archiveflow-dialog").Label(func() string { return get().Title }).Style(kit.Panel(app, 460))
		panel.Children(func() {
			ui.Text(func() string { return get().Title }).Style(
				s.FontSize(sz.Title), s.FontWeight(s.Semibold), s.Wrap(true), s.TextColor(ink))
			ui.Text(func() string { return get().Body }).Style(
				s.FontSize(sz.Meta), s.Wrap(true), s.LineHeight(1.5),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
			ui.Show(func() bool { m.rev.Get(); return m.errTxt != "" }, func() {
				ui.Text(func() string { m.rev.Get(); return m.errTxt }).Key("archiveflow-error").Role(ui.RoleAlert).Style(
					s.FontSize(sz.Meta), s.Wrap(true), s.LineHeight(1.4),
					s.TextColor(func() s.Color { return app.Palette.Get().Error }))
			}, func() {})
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Wrap(true), s.Justify(s.End)).Children(func() {
				kit.Button(app, kit.ButtonProps{Key: "archiveflow-cancel", Height: 30,
					Label:    func() string { return i18n.T("kit.cancel") },
					Disabled: func() bool { m.rev.Get(); return m.busy },
					OnClick: func() {
						if !m.busy {
							m.open.Set(false)
						}
					}})
				ui.Show(func() bool { return get().Secondary != "" }, func() {
					kit.Button(app, kit.ButtonProps{Key: "archiveflow-secondary", Height: 30, Disabled: stopped,
						Label:   func() string { return get().Secondary },
						OnClick: func() { m.run(app, true) }})
				}, func() {})
				kit.Button(app, kit.ButtonProps{Key: "archiveflow-confirm", Height: 30, Disabled: stopped,
					Label: func() string { return get().Label },
					ToneFunc: func() kit.Tone {
						if get().Danger {
							return kit.Danger
						}
						return kit.Primary
					},
					OnClick: func() { m.run(app, false) }})
			})
		})
	})
}
