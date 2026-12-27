package settings

import (
	"strconv"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func searchResults(app *state.App, m *model) {
	sz := kit.Type(app)
	ui.Watch(m.query.Get, func(_, _ string) { m.picked.Set(0) })
	ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.MaxWidth(760), s.Gap(20), s.Padding(28, 40, 40, 40)).Children(func() {
			count := func() string {
				n := len(m.searchHits())
				if n == 1 {
					return i18n.T("settings.searchOne")
				}
				return tf("settings.searchCount", "count", strconv.Itoa(n))
			}
			pageHeader(app, tr("settings.searchTitle"), count)
			ui.Show(func() bool { return len(m.searchHits()) == 0 }, func() {
				ui.Column().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Start)).Children(func() {
					ui.Text(func() string { return tf("settings.searchEmpty", "query", m.query.Get()) }).Style(
						s.FontSize(sz.Body), s.Wrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
					kit.Button(app, kit.ButtonProps{Key: "settings-search-reset", Label: tr("settings.searchClear"), OnClick: func() { m.query.Set("") }})
				})
			}, func() {
				ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
					ui.For(m.searchHits, func(h searchHit) string { return h.section + ":" + h.id }, func(h searchHit) {
						searchResultRow(app, m, h)
					})
				})
			})
		})
	})
}

func searchResultRow(app *state.App, m *model, h searchHit) {
	sz := kit.Type(app)
	index := func() int {
		for i, x := range m.searchHits() {
			if x.section == h.section && x.id == h.id {
				return i
			}
		}
		return -1
	}
	label := func() string {
		if h.labelText != "" {
			return h.labelText
		}
		return i18n.T(h.labelKey)
	}
	path := func() string {
		out := i18n.T("settings.section." + h.section)
		if h.groupKey != "" {
			out += " · " + i18n.T(h.groupKey)
		}
		return out
	}
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(8, 12), s.Radius(8), s.Gap(2), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if m.picked.Get() == index() {
				return app.Palette.Get().Menu
			}
			return s.Transparent
		}),
	).OnHover(func(in bool) {
		if in {
			m.picked.Set(index())
		}
	}).OnClick(func() {
		m.jump(h.section, h.id)
	}).Key("settings-result:" + h.section + ":" + h.id).Role(ui.RoleButton).Label(label).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Center)).Children(func() {
			ui.Text(label).Style(
				s.FontSize(sz.Body), s.FontWeight(s.Medium), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Text(path).Style(
				s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.Shrink(0),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		})
		if h.hasHint {
			ui.Text(func() string {
				if h.hintKey != "" {
					return i18n.T(h.hintKey)
				}
				return h.hintText
			}).Style(
				s.FontSize(sz.Meta), s.Wrap(true), s.MaxLines(2),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
	})
}
