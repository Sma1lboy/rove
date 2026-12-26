package archiveflow

import (
	"context"
	"errors"
	"sync"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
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

var (
	modelsMu sync.Mutex
	models   = map[*state.App]*dialogModel{}
	pending  = map[*state.App]bool{}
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

func Unknown(err error) bool {
	return bridge.Uncertain(err) || errors.Is(err, context.DeadlineExceeded)
}

func ErrorText(err error) string {
	if Unknown(err) {
		return i18n.Peek("archive.unknown")
	}
	return bridge.ErrorText(err)
}

func Toast(t ui.Toast) {
	ui.Current().AddToast(t)
}

func toastError(text string) {
	Toast(ui.Toast{ID: "archiveflow-error", Type: "error", Title: text})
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
			if spec.ErrText != nil && !Unknown(err) {
				text = spec.ErrText(err)
			}
			if !m.open.Peek() {
				toastError(text)
				return
			}
			if spec.Escalate != nil {
				if next := spec.Escalate(err, secondary); next != nil {
					m.spec = *next
					return
				}
			}
			m.errTxt, m.locked = text, Unknown(err)
		})
	}()
}

func Dialogs(app *state.App) {
	m := modelFor(app)
	sz := theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
	get := func() Spec { m.rev.Get(); return m.spec }
	ink := func() s.Color { return app.Palette.Get().Ink }
	button := func(key string, label func() string, run func()) ui.Element {
		b := ui.Button(label).Key(key).Label(label).OnClick(run)
		b.Style(
			s.Height(30), s.Padding(0, 12), s.Radius(8), s.FontSize(sz.Meta), s.FontWeight(s.Medium),
			s.TextColor(ink), s.Background(func() s.Color { return app.Palette.Get().Paper }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		return b
	}
	stopped := func() bool { m.rev.Get(); return m.busy || m.locked }
	ui.Dialog(m.open, func(panel ui.Element) {
		panel.Key("archiveflow-dialog").Label(func() string { return get().Title }).Style(
			s.Width(460), s.MaxWidth(s.Percent(100)), s.Padding(20), s.Gap(14), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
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
				button("archiveflow-cancel", func() string { return i18n.T("archive.cancel") }, func() {
					if !m.busy {
						m.open.Set(false)
					}
				}).Disabled(func() bool { m.rev.Get(); return m.busy })
				ui.Show(func() bool { return get().Secondary != "" }, func() {
					button("archiveflow-secondary", func() string { return get().Secondary }, func() { m.run(app, true) }).
						Disabled(stopped)
				}, func() {})
				button("archiveflow-confirm", func() string { return get().Label }, func() { m.run(app, false) }).
					Disabled(stopped).
					Style(s.TextColor(func() s.Color {
						if get().Danger {
							return app.Palette.Get().Error
						}
						return app.Palette.Get().Accent
					}))
			})
		})
	})
}
