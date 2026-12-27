package desktop

import (
	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func BridgeLostView(app *state.App) {
	sz := kit.Type(app)
	text := func(key string) func() string { return func() string { return i18n.T(key) } }
	exportAll := func() {
		go ExportDiagnostics(app, mygo.CurrentWindow())
	}
	ui.Column().Style(
		s.Position(s.Absolute), s.Top(0), s.Left(0), s.Right(0), s.Bottom(0), s.ZIndex(100),
		s.Align(s.Center), s.Justify(s.Center), s.Gap(12), s.Padding(32),
		s.Background(func() s.Color { return app.Palette.Get().Paper.Alpha(0.96) }),
	).Children(func() {
		ui.Text(func() string { return i18n.T("desktop.bridgeLostTitle") }).Role(ui.RoleHeading).Level(1).Style(
			s.FontSize(sz.Display), s.FontWeight(s.Semibold), s.TextAlign(s.Center), s.MaxWidth(520), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Text(func() string { return i18n.T("desktop.bridgeLostBody") }).Style(
			s.FontSize(sz.Body), s.MaxWidth(480), s.TextAlign(s.Center), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Row().Style(s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
			kit.Button(app, kit.ButtonProps{Key: "bridge-lost-restart", Label: text("desktop.bridgeLostRestart"), Tone: kit.Primary, Height: 32, OnClick: func() { mygo.App.Relaunch() }})
			kit.Button(app, kit.ButtonProps{Key: "bridge-lost-quit", Label: text("desktop.quit"), Height: 32, OnClick: mygo.App.Quit})
		})
		ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
			kit.Link(app, "bridge-lost-log", text("desktop.showLog"), RevealLog, kit.Muted)
			kit.Link(app, "bridge-lost-export", text("desktop.exportDiagnostics"), exportAll, kit.Muted)
		})
		ui.Text(func() string { return LogPath() }).Style(
			s.Font(theme.MonoFont), s.FontSize(sz.Meta), s.MaxWidth(480), s.TextAlign(s.Center), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	})
}
