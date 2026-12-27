package update

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type ask struct {
	current, latest string
	notes           []note
}

type news struct {
	from, to string
	note     *note
}

func shell(app *state.App, sz theme.TypeScale, panel ui.Element, key string, width float32, title func() string, close func()) {
	panel.Key(key).Label(title).Style(
		s.Width(width), s.MaxWidth(s.Percent(92)), s.MaxHeight(s.Percent(76)), s.Padding(24), s.Gap(16),
		s.Radius(14), s.Background(func() s.Color { return app.Palette.Get().Menu }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	)
	panel.Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Center), s.NoShrink(true)).Children(func() {
			ui.Text(title).Style(
				s.FontSize(sz.Display), s.FontWeight(s.Semibold), s.Wrap(true), s.Grow(1), s.MinWidth(0),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Box().Style(
				s.Width(28), s.Height(28), s.Radius(8), s.Align(s.Center), s.Justify(s.Center), s.NoShrink(true),
				s.Cursor(s.CursorPointer),
			).OnClick(close).Key(key + "-x").Role(ui.RoleButton).
				Label(func() string { return i18n.T("update.dialogClose") }).Children(func() {
				icons.Icon("close").Style(s.Width(16), s.Height(16), s.TextColor(muted(app)))
			})
		})
	})
}

func scroller(fn func()) {
	ui.ScrollView().Style(s.Width(s.Fill), s.Shrink(1), s.MinHeight(0)).Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.Gap(12)).Children(fn)
	})
}

func actions(fn func()) {
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Justify(s.End), s.NoShrink(true)).Children(fn)
}

func promptDialog(app *state.App, m *Model) {
	ui.DialogFor(m.Ask, func(a *ask, panel ui.Element) {
		sz := theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
		width := float32(440)
		if len(a.notes) > 0 {
			width = 620
		}
		close := func() { m.Ask.Set(nil) }
		shell(app, sz, panel, "update-prompt", width, func() string {
			return fill("update.promptTitle", "version", a.latest)
		}, close)
		panel.Children(func() {
			scroller(func() {
				line(app, sz, "update-prompt-body", func() string {
					return fill("update.promptBody", "current", a.current)
				}, muted(app))
				ui.Dynamic(func() {
					if len(a.notes) == 1 {
						releaseNotes(app, m, sz, a.notes[0])
						return
					}
					notesRange(app, m, sz, a.notes)
				})
			})
			actions(func() {
				ui.Box().Style(s.Cursor(s.CursorPointer)).OnClick(func() { m.skip(a.latest) }).
					Key("update-prompt-skip").Role(ui.RoleButton).
					Label(func() string { return i18n.T("update.promptSkip") }).Children(func() {
					ui.Text(func() string { return i18n.T("update.promptSkip") }).Style(
						s.FontSize(sz.Meta), s.TextColor(func() s.Color {
							p := app.Palette.Get()
							return p.Accent.Mix(p.Ink, 0.15)
						}),
					)
				})
				ui.Box().Style(s.Grow(1))
				kit.Button(app, kit.ButtonProps{Key: "update-prompt-later", Label: func() string { return i18n.T("update.promptLater") }, OnClick: close})
				kit.Button(app, kit.ButtonProps{Key: "update-prompt-yes", Label: func() string { return i18n.T("update.promptYes") }, Tone: kit.Primary, OnClick: m.accept}).Focus()
			})
		})
	})
}

func newsDialog(app *state.App, m *Model) {
	ui.DialogFor(m.News, func(n *news, panel ui.Element) {
		sz := theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
		close := func() { m.News.Set(nil) }
		shell(app, sz, panel, "whats-new", 620, func() string { return i18n.T("update.newsTitle") }, close)
		panel.OverlayShortcut(0, ui.KeyQ, close)
		panel.Children(func() {
			line(app, sz, "whats-new-upgraded", func() string {
				return fill("update.newsUpgraded", "from", n.from, "to", n.to)
			}, muted(app))
			scroller(func() {
				ui.Dynamic(func() {
					if n.note == nil {
						line(app, sz, "whats-new-none", func() string { return i18n.T("update.newsUnavailable") }, muted(app))
						return
					}
					releaseNotes(app, m, sz, *n.note)
				})
			})
			actions(func() {
				ui.Text(func() string { return i18n.T("update.newsKeys") }).Style(
					s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.TextColor(muted(app)),
				)
				ui.Box().Style(s.Grow(1))
				kit.Button(app, kit.ButtonProps{Key: "whats-new-open", Label: func() string { return i18n.T("update.newsOpenRelease") }, OnClick: func() {
					url := releaseBase + n.to
					if n.note != nil && n.note.URL != "" {
						url = n.note.URL
					}
					_ = m.open(url)
				}})
				kit.Button(app, kit.ButtonProps{Key: "whats-new-continue", Label: func() string { return i18n.T("update.newsContinue") }, Tone: kit.Primary, OnClick: close}).Focus()
			})
		})
	})
}
