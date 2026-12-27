package kanban

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func pageHead(app *state.App, title, note func() string, tools func()) {
	sz := kit.Type(app)
	ui.Row().Style(s.Width(s.Fill), s.Padding(24, 24, 12, 24), s.Gap(12), s.Align(s.Start)).Children(func() {
		ui.Column().Style(s.Grow(1), s.MinWidth(0)).Children(func() {
			ui.Row().Style(s.Height(32), s.Align(s.Center)).Children(func() {
				ui.Text(title).Style(
					s.FontSize(sz.Display), s.FontWeight(s.Semibold), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			})
			ui.Show(func() bool { return note() != "" }, func() {
				ui.Text(note).Style(s.FontSize(sz.Body), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
			}, func() {})
		})
		ui.Row().Style(s.Gap(8), s.Align(s.Center), s.NoShrink(true)).Children(tools)
	})
}

func projectPick(app *state.App, key, current string, repos []string, pick func(string)) {
	if current == "" {
		return
	}
	label := kit.Fixed(projectLabel(current, repos))
	if len(repos) < 2 {
		ui.Text(label).Style(s.FontSize(kit.Type(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
		return
	}
	kit.Dropdown(app, key, label, func(menu *ui.Menu) {
		for _, repo := range repos {
			menu.Item(projectLabel(repo, repos)).Checked(repo == current).OnClick(func() { pick(repo) })
		}
	})
}

func loadFailed(app *state.App, key, message string, retry func()) {
	ui.Row().Style(s.Width(s.Fill), s.Padding(8, 24), s.Gap(10), s.Align(s.Center)).Children(func() {
		ui.Text(func() string { return strings.ReplaceAll(i18nT("kanban.loadFailed"), "{error}", message) }).Style(
			s.FontSize(kit.Type(app).Body), s.Shrink(1), s.MinWidth(0), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Error }),
		)
		kit.Button(app, kit.ButtonProps{Key: key, Label: tr("kit.retry"), OnClick: retry})
	})
}

func muted(app *state.App, text func() string) ui.Element {
	return ui.Text(text).Style(
		s.FontSize(kit.Type(app).Meta), s.Wrap(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func legend(app *state.App, key string) {
	ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Wrap(true)).Children(func() {
		for _, part := range strings.Split(i18nT(key), " · ") {
			muted(app, kit.Fixed(part))
		}
	})
}
