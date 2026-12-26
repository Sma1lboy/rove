package composer

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

func Register(r *feature.Registry) {
	r.AddComposerControl(feature.ComposerControl{ID: "composer.commands", View: commandsButton})
	r.AddComposerArea(feature.ComposerArea{ID: "composer.attachments", View: attachmentsArea})
	r.AddComposerKeyHook(feature.ComposerKeyHook{ID: "composer.slash", Handle: slashHook})
}

func commandsButton(app *state.App, _ feature.ComposerHandle) {
	ui.Button("").Key("composer-commands").Label(func() string { return i18n.T("composer.commands") }).
		OnClick(func() { app.PaletteOpen.Set(true) }).
		Style(
			s.Height(28), s.Padding(0, 8), s.Radius(8), s.Gap(4), s.Align(s.Center),
			s.BorderWidth(0), s.Background(s.Transparent),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			s.Hover(s.Background(s.Palette.SurfaceHover)),
		).Children(func() {
		icons.Icon("slash").Style(
			s.Width(14), s.Height(14),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Text(func() string { return i18n.T("composer.commands") }).Style(
			s.FontSize(12), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	})
}

func attachmentsArea(app *state.App, h feature.ComposerHandle) {
	ui.Show(func() bool { return len(h.Attachments()) > 0 }, func() {
		ui.Column().Style(s.Width(s.Fill), s.Padding(0, 2), s.Gap(4)).Children(func() {
			ui.Text(func() string { return i18n.T("composer.attachments") }).Style(
				s.FontSize(11), s.FontWeight(s.Medium),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			ui.Row().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
				ui.For(h.Attachments, func(a feature.Attachment) string { return a.Path }, func(a feature.Attachment) {
					ui.Row().Style(
						s.Padding(4, 8), s.Radius(8), s.Gap(4), s.Align(s.Center),
						s.Background(func() s.Color { return app.Palette.Get().Inset }),
					).Children(func() {
						icons.Icon("paperclip").Style(
							s.Width(12), s.Height(12),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
						ui.Text(a.Name).Style(
							s.FontSize(12), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						)
					})
				})
			})
		})
	}, func() {})
}

func slashHook(app *state.App, h feature.ComposerHandle, k feature.ComposerKey) bool {
	if k.Typed != "/" || strings.TrimSpace(h.Draft()) != "/" {
		return false
	}
	h.SetDraft("")
	app.PaletteOpen.Set(true)
	return true
}
