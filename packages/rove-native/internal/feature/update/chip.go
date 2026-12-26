package update

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

// Chip is the update mark in the sidebar's brand row.
func Chip(app *state.App) {
	m := modelFor(app)
	sz := theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
	latest := func() string {
		if in := m.Reply.Get().Info; in != nil && in.HasUpdate {
			return in.Latest
		}
		return ""
	}
	hint := func() string { return fill("update.available", "version", latest()) }
	warning := func() s.Color { return app.Palette.Get().Warning }
	ui.Show(func() bool { return m.Notify.Get() && latest() != "" }, func() {
		ui.Row().Style(
			s.Height(24), s.Gap(4), s.Align(s.Center), s.Shrink(1), s.MinWidth(0), s.MarginTop(4),
			s.Cursor(s.CursorPointer),
		).OnClick(func() { app.Page.Set(pageID) }).Key("rail-update").Role(ui.RoleButton).
			Label(func() string { return i18n.T("update.title") + " · " + hint() }).
			Tooltip(hint).Children(func() {
			icons.Icon("arrow-up").Style(s.Width(12), s.Height(12), s.NoShrink(true), s.TextColor(warning))
			ui.Text(latest).Style(
				s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
				s.Shrink(1), s.MinWidth(0), s.TextColor(warning),
			)
		})
	}, func() {})
}
