package desktop

import (
	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func BridgeLostView(app *state.App) {
	exportAll := func() {
		go ExportDiagnostics(app, mygo.CurrentWindow())
	}
	ui.Column().Style(
		s.Position(s.Absolute), s.Top(0), s.Left(0), s.Right(0), s.Bottom(0), s.ZIndex(100),
		s.Align(s.Center), s.Justify(s.Center), s.Gap(12), s.Padding(32),
		s.Background(func() s.Color { return app.Palette.Get().Paper.Alpha(0.96) }),
	).Children(func() {
		ui.Text(func() string { return i18n.T("desktop.bridgeLostTitle") }).Role(ui.RoleHeading).Level(1).Style(
			s.FontSize(18), s.FontWeight(s.Semibold), s.TextAlign(s.Center), s.MaxWidth(520), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Text(func() string { return i18n.T("desktop.bridgeLostBody") }).Style(
			s.FontSize(13), s.MaxWidth(480), s.TextAlign(s.Center), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Row().Style(s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
			ui.Button(func() string { return i18n.T("desktop.bridgeLostRestart") }).Key("bridge-lost-restart").
				OnClick(func() { mygo.App.Relaunch() }).
				Style(
					s.Height(32), s.Padding(0, 14), s.Radius(6), s.FontSize(13), s.FontWeight(s.Medium),
					s.Background(func() s.Color { return app.Palette.Get().Accent }),
					s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
					s.BorderWidth(0),
					s.Hover(s.Background(s.Palette.AccentHover)),
				)
			ui.Button(func() string { return i18n.T("desktop.quit") }).Key("bridge-lost-quit").
				OnClick(func() { mygo.App.Quit() }).
				Style(
					s.Height(32), s.Padding(0, 12), s.Radius(6), s.FontSize(13),
					s.Background(func() s.Color { return app.Palette.Get().Surface }),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
					s.Hover(s.Background(s.Palette.SurfaceHover)),
				)
		})
		ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Button(func() string { return i18n.T("desktop.showLog") }).Key("bridge-lost-log").
				OnClick(RevealLog).
				Style(
					s.Height(28), s.Padding(0, 10), s.Radius(6), s.FontSize(12),
					s.Background(s.Transparent), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					s.Hover(s.Background(s.Palette.SurfaceHover), s.TextColor(s.Palette.Text)),
				)
			ui.Button(func() string { return i18n.T("desktop.exportDiagnostics") }).Key("bridge-lost-export").
				OnClick(exportAll).
				Style(
					s.Height(28), s.Padding(0, 10), s.Radius(6), s.FontSize(12),
					s.Background(s.Transparent), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					s.Hover(s.Background(s.Palette.SurfaceHover), s.TextColor(s.Palette.Text)),
				)
		})
		ui.Text(func() string { return LogPath() }).Style(
			s.Font(theme.MonoFont), s.FontSize(11), s.MaxWidth(480), s.TextAlign(s.Center), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	})
}
