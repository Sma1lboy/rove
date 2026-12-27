package desktop

import (
	"log"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/theme"
)

var (
	setupBg      = s.Hex("#141413")
	setupText    = s.Hex("#ece9e1")
	setupMuted   = s.Hex("#a8a499")
	setupPrimary = s.Hex("#cc785c")
	setupError   = s.Hex("#e0715f")
	setupLog     = s.Hex("#1d1c1a")
)

func SetupView(found func(bin string)) func() {
	phase := ui.NewSignal("idle")
	status := ui.NewSignal("")
	output := ui.NewSignal("")
	var ctx *ui.Context
	busy := func() bool { return phase.Get() == "busy" || phase.Get() == "done" }
	done := func(bin string) {
		ctx.Post(func() {
			phase.Set("done")
			status.Set(i18n.Peek("desktop.installDone"))
		})
		found(bin)
	}
	install := func() {
		if phase.Peek() == "busy" || phase.Peek() == "done" {
			return
		}
		run, shown := installCommand()
		log.Printf("install: %s", shown)
		phase.Set("busy")
		status.Set(i18n.Peek("desktop.installing"))
		output.Set("$ " + shown + "\n")
		go func() {
			bin, err := runInstall(run, func(chunk string) {
				ctx.Post(func() { output.Update(func(all string) string { return all + chunk }) })
			})
			if err != nil {
				log.Printf("install failed: %v", err)
				ctx.Post(func() {
					phase.Set("failed")
					status.Set(err.Error())
				})
				return
			}
			done(bin)
		}()
	}
	choose := func() {
		if phase.Peek() == "busy" || phase.Peek() == "done" {
			return
		}
		go func() {
			if bin := ChooseRoveProgram(mygo.CurrentWindow()); bin != "" {
				done(bin)
			}
		}()
	}
	return func() {
		ctx = ui.Current()
		ui.Column().Style(
			s.Width(s.Fill), s.Height(s.Fill), s.Padding(44, 32, 24, 32), s.Gap(12), s.Background(setupBg),
		).DragWindow().Children(func() {
			ui.Text(func() string { return i18n.T("desktop.installTitle") }).Role(ui.RoleHeading).Level(1).Style(
				s.FontSize(20), s.FontWeight(s.Semibold), s.TextColor(setupText),
			)
			ui.Text(func() string { return i18n.T("desktop.installBody") }).Style(
				s.FontSize(14), s.LineHeight(1.5), s.TextColor(setupMuted), s.Wrap(true),
			)
			ui.Row().Style(s.Width(s.Fill), s.Gap(16), s.Margin(4, 0, 0, 0), s.Align(s.Center), s.Wrap(true),
				s.Opacity(func() float32 {
					if busy() {
						return 0.5
					}
					return 1
				}),
			).Children(func() {
				ui.Button(func() string {
					if phase.Get() == "failed" {
						return i18n.T("desktop.tryAgain")
					}
					return i18n.T("desktop.installAction")
				}).Key("setup-install").Disabled(busy).OnClick(install).Style(
					s.Padding(7, 16), s.Radius(4), s.FontSize(14), s.FontWeight(s.Semibold),
					s.Background(setupPrimary), s.TextColor(setupBg), s.BorderWidth(0),
				)
				ui.Button(func() string { return i18n.T("desktop.chooseAction") }).Key("setup-choose").
					Disabled(busy).OnClick(choose).Style(
					s.Padding(0), s.FontSize(13), s.Underline(true), s.BorderWidth(0),
					s.Background(s.Transparent), s.TextColor(setupMuted), s.Hover(s.TextColor(setupText)),
				)
			})
			ui.Text(func() string { return status.Get() }).Role(ui.RoleStatus).Style(
				s.MinHeight(21), s.FontSize(14), s.Wrap(true),
				s.TextColor(func() s.Color {
					if phase.Get() == "failed" {
						return setupError
					}
					return setupMuted
				}),
			)
			ui.Show(func() bool { return output.Get() != "" }, func() {
				ui.Box().Style(
					s.Grow(1), s.Basis(0), s.MinHeight(0), s.Width(s.Fill), s.Radius(4),
					s.Background(setupLog), s.Padding(10, 12), s.Overflow(s.Scroll),
				).FollowEnd().Children(func() {
					ui.Text(func() string { return output.Get() }).Selectable().Style(
						s.Font(theme.MonoFont), s.FontSize(12), s.LineHeight(1.5), s.TextColor(setupMuted), s.Wrap(true),
					)
				})
			}, func() {})
		})
	}
}
