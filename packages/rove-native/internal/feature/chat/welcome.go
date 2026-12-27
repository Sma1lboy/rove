package chat

import (
	"rove-native/internal/kit"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

var welcomeLast = map[*state.App]*welcomeEnv{}

func Welcome(app *state.App) {
	welcomeView(app)
}

func welcomeView(app *state.App) {
	c := ui.Current()
	size := c.Size()
	env := ui.NewSignal(welcomeLast[app])
	stale := ui.NewSignal(welcomeLast[app] != nil)
	failed := ui.NewSignal("")
	attempt := ui.NewSignal(0)
	conns := ui.NewSignal[*welcomeConnectors](nil)
	gen, wasActive := 0, false
	ui.Effect(func() {
		conn := app.Conn.Get()
		_ = attempt.Get()
		active := c.WindowActive().Get()
		blurred := wasActive && !active
		wasActive = active
		if blurred {
			return
		}
		gen++
		my := gen
		go func() {
			var res welcomeEnv
			err := welcomeCall(app, "welcome.env", nil, &res)
			app.Post(func() {
				if my != gen {
					return
				}
				stale.Set(false)
				if err != nil {
					failed.Set(kit.ErrorText(err))
					return
				}
				welcomeLast[app] = &res
				env.Set(&res)
				failed.Set("")
			})
		}()
		if conn.Status != state.Open {
			return
		}
		go func() {
			res := readWelcomeConnectors(app)
			app.Post(func() {
				if my == gen {
					conns.Set(&res)
				}
			})
		}()
	})
	ink := func() s.Color { return app.Palette.Get().Ink }
	ui.ScrollView().Style(s.Grow(1), s.Width(s.Fill), s.Height(s.Fill)).Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.Align(s.Center)).Children(func() {
			ui.Column().Style(
				s.Width(520), s.MaxWidth(s.Percent(100)),
				s.PaddingTop(func() float32 { // 8.5: rove-web's pt-2 and hairline above every session pane.
					return 36.5 + min(max(size.Get().Height/2-336, 0), 192)
				}),
				s.PaddingBottom(28), s.PaddingLeft(20), s.PaddingRight(20),
				s.Gap(16), s.Align(s.Center),
			).Children(func() {
				welcomePlate(app)
				ui.Column().Style(s.Width(s.Fill), s.Gap(4), s.Align(s.Center)).Children(func() {
					ui.Text(func() string { return i18n.T("welcome.title") }).
						Role(ui.RoleHeading).Level(1).Style(
						s.FontSize(kit.Type(app).Title), s.FontWeight(s.Semibold), s.TextAlign(s.Center),
						s.LineHeight(theme.BodyLineHeight), s.TextColor(ink),
					)
					ui.Text(func() string { return i18n.T("welcome.body") }).Style(
						s.FontSize(kit.Type(app).Body), s.LineHeight(theme.BodyLineHeight), s.TextAlign(s.Center),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
				kit.Button(app, kit.ButtonProps{Key: "welcome-start-first", Tone: kit.Primary, Label: func() string { return i18n.T("welcome.start") }, OnClick: func() {
					seed := state.NewSessionSeed{Ungrouped: true}
					if e := env.Peek(); e != nil && e.Start != nil && e.Start.Repo != "" {
						seed = state.NewSessionSeed{Repo: e.Start.Repo}
					}
					feature.OpenNewSession(app, seed)
				}})
				ui.Dynamic(func() {
					if e := env.Get(); e != nil {
						welcomeChecks(app, c, *e, conns, stale)
						return
					}
					welcomePending(app, failed, attempt)
				})
			})
		})
	})
}

func welcomePending(app *state.App, failed *ui.Signal[string], attempt *ui.Signal[int]) {
	ui.Dynamic(func() {
		msg := failed.Get()
		if msg == "" {
			pulse := ui.Loop(time.Second*2, ui.Bounce(ui.EaseInOut))
			ui.Column().Style(s.Width(s.Fill)).Label(func() string { return i18n.T("welcome.loading") }).Children(func() {
				for _, width := range []float32{60, 40, 50, 60} {
					ui.Row().Style(s.Width(s.Fill), s.Height(36), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
						ui.Box().Style(
							s.Width(s.Percent(width)), s.Height(12), s.Radius(8),
							s.Background(func() s.Color { return app.Palette.Get().Hover }),
							s.Opacity(func() float32 { return 0.5 + 0.5*pulse.Get() }),
						)
					})
				}
			})
			return
		}
		ui.Row().Style(s.Width(s.Fill), s.Padding(12, 0), s.Gap(12), s.Align(s.Center), s.Justify(s.Center), s.Wrap(true)).Children(func() {
			ui.Text(strings.Replace(i18n.T("welcome.failed"), "{error}", msg, 1)).Style(
				s.FontSize(kit.Type(app).Meta),
				s.TextColor(func() s.Color { return app.Palette.Get().Error }),
			)
			kit.Button(app, kit.ButtonProps{Key: "welcome-retry", Label: func() string { return i18n.T("welcome.retry") }, OnClick: func() {
				failed.Set("")
				attempt.Set(attempt.Peek() + 1)
			}})
		})
	})
}
