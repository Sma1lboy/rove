package settings

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

func init() {
	registerSection(sectionDef{
		id:     "browser",
		icon:   "world",
		view:   browserView,
		search: browserSearch,
	})
}

func browserSearch() []searchRow {
	return []searchRow{
		{id: "browser.import", labelKey: "settings.section.browser", hintKey: "settings.browser.note", keywords: "browser cookies import 浏览器 Cookie 导入"},
	}
}

func browserView(app *state.App, _ *model) {
	ui.Column().Style(s.Width(s.Fill)).Children(func() {
		ui.Text(tr("settings.browser.note")).Style(
			s.FontSize(13), s.Wrap(true), s.LineHeight(1.45),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	})
}
