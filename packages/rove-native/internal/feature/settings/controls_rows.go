package settings

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func settingStackRow(app *state.App, id string, label func() string, hint func() string, body func()) {
	sz := kit.Type(app)
	row := ui.Column().Style(
		s.Width(s.Fill), s.Padding(12, 16), s.Gap(12),
		s.Background(func() s.Color {
			if m := modelOf(app); m != nil && m.highlight.Get() == id {
				return app.Palette.Get().AccentSoft
			}
			return s.Transparent
		}),
	).Key("setting:" + id).Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
			ui.Text(label).Style(
				s.FontSize(sz.Body), s.FontWeight(s.Medium), s.LineHeight(theme.BodyLineHeight),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			if hint != nil {
				ui.Show(func() bool { return hint() != "" }, func() {
					codeText(app, hint).Style(
						s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}, func() {})
			}
		})
		body()
	})
	registerRowRef(app, id, &row)
}

func (m *model) toggleRow(app *state.App, id, labelKey, hintKey, prefKey string, fallback bool) {
	sig := bindBool(m, prefKey, fallback)
	settingRow(app, id, tr(labelKey), hintOrNil(hintKey), func() {
		ui.Switch(sig, "").Key("setting-toggle:" + id).Label(tr(labelKey))
	})
}

func (m *model) enumToggleRow(app *state.App, id, labelKey, hintKey, prefKey, onValue, offValue, fallback string) {
	get := func() bool { return m.current().scalarStr(prefKey, fallback) == onValue }
	sig := ui.NewSignal(m.peek().scalarStr(prefKey, fallback) == onValue)
	ui.Watch(sig.Get, func(v, _ bool) {
		if v != get() {
			if v {
				m.setPref(prefKey, onValue)
			} else {
				m.setPref(prefKey, offValue)
			}
		}
	})
	ui.Watch(get, func(v, _ bool) {
		if sig.Peek() != v {
			sig.Set(v)
		}
	})
	settingRow(app, id, tr(labelKey), hintOrNil(hintKey), func() {
		ui.Switch(sig, "").Key("setting-toggle:" + id).Label(tr(labelKey))
	})
}

func readOnlyRow(app *state.App, id string, label, hint, value func() string) {
	sz := kit.Type(app)
	var control func()
	if value != nil {
		control = func() {
			ui.Text(value).Style(
				s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.MaxWidth(320), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
	}
	settingRow(app, id, label, hint, control)
}
