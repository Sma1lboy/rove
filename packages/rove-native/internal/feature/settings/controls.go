package settings

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func bindBool(m *model, prefKey string, fallback bool) *ui.Signal[bool] {
	sig := ui.NewSignal(m.peek().boolv(prefKey, fallback))
	ui.Watch(sig.Get, func(v, _ bool) {
		if m.current().boolv(prefKey, fallback) != v {
			m.setPref(prefKey, v)
		}
	})
	ui.Watch(func() bool { return m.current().boolv(prefKey, fallback) }, func(v, _ bool) {
		if sig.Peek() != v {
			sig.Set(v)
		}
	})
	return sig
}

func hintOrNil(hintKey string) func() string {
	if hintKey == "" {
		return nil
	}
	return tr(hintKey)
}

func settingRow(app *state.App, id string, label func() string, hint func() string, control func()) ui.Element {
	return settingRowBelow(app, id, label, hint, nil, control)
}

func settingRowBelow(app *state.App, id string, label func() string, hint func() string, below func(), control func()) ui.Element {
	sz := kit.Type(app)
	row := ui.Row().Style(
		s.Width(s.Fill), s.MinHeight(48), s.Padding(12, 16), s.Gap(16),
		s.Align(s.Center), s.Justify(s.SpaceBetween),
		s.Background(func() s.Color {
			if m := modelOf(app); m != nil && m.highlight.Get() == id {
				return app.Palette.Get().AccentSoft
			}
			return s.Transparent
		}),
	).Key("setting:" + id).Children(func() {
		ui.Column().Style(s.Grow(1), s.MinWidth(140), s.Gap(4)).Children(func() {
			ui.Text(label).Style(
				s.FontSize(sz.Body), s.FontWeight(s.Medium),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			if hint != nil {
				ui.Show(func() bool { return hint() != "" }, func() {
					ui.Text(hint).Style(
						s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}, func() {})
			}
			if below != nil {
				below()
			}
		})
		if control != nil {
			ui.Row().Style(s.Align(s.Center), s.Gap(6), s.Shrink(0), s.Justify(s.End)).Children(control)
		}
	})
	registerRowRef(app, id, &row)
	return row
}

func settingGroup(app *state.App, titleKey string, rows ...func()) ui.Element {
	return settingGroupFoot(app, titleKey, nil, rows...)
}

func settingGroupFoot(app *state.App, titleKey string, foot func() string, rows ...func()) ui.Element {
	sz := kit.Type(app)
	return ui.Column().Style(s.Width(s.Fill)).Children(func() {
		if titleKey != "" {
			ui.Text(tr(titleKey)).Style(
				s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.Padding(0, 16, 8, 16),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}
		ui.Column().Style(
			s.Width(s.Fill), s.Radius(12), s.Overflow(s.Clip),
			s.Background(func() s.Color { return app.Palette.Get().Surface }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		).Children(func() {
			for i, build := range rows {
				if i > 0 {
					rowDivider(app)
				}
				build()
			}
		})
		if foot != nil {
			ui.Show(func() bool { return foot() != "" }, func() {
				ui.Text(foot).Style(
					s.FontSize(sz.Meta), s.Padding(8, 16, 0, 16), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			}, func() {})
		}
	})
}

func settingGroupTitle(app *state.App, title func() string, rows ...func()) {
	sz := kit.Type(app)
	ui.Column().Style(s.Width(s.Fill)).Children(func() {
		ui.Text(title).Style(
			s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.Padding(0, 16, 8, 16),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		ui.Column().Style(
			s.Width(s.Fill), s.Radius(12), s.Overflow(s.Clip),
			s.Background(func() s.Color { return app.Palette.Get().Surface }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		).Children(func() {
			for i, build := range rows {
				if i > 0 {
					rowDivider(app)
				}
				build()
			}
		})
	})
}

func rowDivider(app *state.App) {
	ui.Row().Style(s.Width(s.Fill), s.Padding(0, 16)).Children(func() {
		ui.Box().Style(
			s.Width(s.Fill), s.Height(1),
			s.Background(func() s.Color { return app.Palette.Get().LineFaint }),
		)
	})
}

func withDivider(app *state.App, isFirst func() bool, build func()) {
	ui.Show(func() bool { return !isFirst() }, func() {
		rowDivider(app)
	}, func() {})
	build()
}
