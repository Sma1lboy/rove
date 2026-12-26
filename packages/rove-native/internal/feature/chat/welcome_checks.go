package chat

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type welcomeCheck struct {
	OK       bool
	Label    string
	FixLabel string
	FixKey   string
	Fix      func()
}

func fillList(template, list string) string {
	return strings.Replace(template, "{list}", list, 1)
}

func welcomeChecksFor(app *state.App, c *ui.Context, env welcomeEnv) []welcomeCheck {
	names := func(list []welcomeEngine) string {
		parts := make([]string, 0, len(list))
		for _, e := range list {
			parts = append(parts, e.Name)
		}
		return strings.Join(parts, ", ")
	}
	all := append(append([]welcomeEngine{}, env.Engines...), env.SignedOut...)
	signedIn := make([]welcomeEngine, 0, len(env.Engines))
	for _, e := range env.Engines {
		if e.Login != "unknown" {
			signedIn = append(signedIn, e)
		}
	}
	engineLabel := i18n.T("welcome.engineMissing")
	if len(all) > 0 {
		engineLabel = fillList(i18n.T("welcome.engineFound"), names(all))
	}
	loginLabel := i18n.T("welcome.loginWaiting")
	switch {
	case len(signedIn) > 0:
		loginLabel = fillList(i18n.T("welcome.loginFound"), names(signedIn))
	case len(env.Engines) > 0:
		loginLabel = fillList(i18n.T("welcome.loginUnknown"), names(env.Engines))
	case len(env.SignedOut) > 0:
		loginLabel = fillList(i18n.T("welcome.loginMissing"), names(env.SignedOut))
	}
	login := welcomeCheck{OK: len(env.Engines) > 0, Label: loginLabel, FixKey: "welcome-fix:login"}
	if len(env.SignedOut) > 0 {
		first := env.SignedOut[0]
		login.FixLabel = strings.Replace(i18n.T("welcome.loginFix"), "{name}", first.Name, 1)
		login.Fix = func() { welcomeStartLogin(app, c, first) }
	}
	return []welcomeCheck{
		{OK: len(all) > 0, Label: engineLabel, FixLabel: i18n.T("welcome.engineFix"), FixKey: "welcome-fix:engine", Fix: func() {
			app.PageArg.Set("engines")
			app.Page.Set("settings")
		}},
		login,
	}
}

func welcomeChecks(app *state.App, c *ui.Context, env welcomeEnv, conns *ui.Signal[*welcomeConnectors], stale *ui.Signal[bool]) {
	checks := welcomeChecksFor(app, c, env)
	next := -1
	for i, chk := range checks {
		if !chk.OK {
			next = i
			break
		}
	}
	line := func() s.Color { return app.Palette.Get().Line }
	subtle := func() s.Color { return app.Palette.Get().Subtle }
	meta := welcomeType(app).Meta
	ui.Column().Style(
		s.Width(s.Fill), s.Gap(16),
		s.Opacity(func() float32 {
			if stale.Get() {
				return 0.5
			}
			return 1
		}),
	).Children(func() {
		ui.Column().Style(
			s.Width(s.Fill), s.Padding(0, 16), s.Radius(12), s.BorderWidth(0.5), s.BorderColor(line),
			s.Background(func() s.Color { return app.Palette.Get().Surface }),
		).Children(func() {
			for i, chk := range checks {
				if i > 0 {
					ui.Box().Style(s.Width(s.Fill), s.Height(0.5), s.Background(line))
				}
				ui.Row().Style(s.Width(s.Fill), s.MinHeight(36), s.Padding(4, 0), s.Gap(8), s.Align(s.Center)).Children(func() {
					iconName := "close"
					if chk.OK {
						iconName = "check"
					}
					icons.Icon(iconName).Style(
						s.Width(meta), s.Height(meta), s.NoShrink(true),
						s.TextColor(func() s.Color {
							if chk.OK {
								return app.Palette.Get().Success
							}
							return app.Palette.Get().Warning
						}),
					)
					ui.Text(chk.Label).Style(
						s.FontSize(meta), s.LineHeight(theme.BodyLineHeight), s.Grow(1), s.MinWidth(0), s.SingleLine(chk.OK),
						s.TextColor(func() s.Color {
							if chk.OK {
								return app.Palette.Get().Subtle
							}
							return app.Palette.Get().Ink
						}),
					)
					if i == next && chk.Fix != nil {
						welcomeButton(app, chk.FixKey, func() string { return chk.FixLabel }, welcomeSmall, chk.Fix)
					}
				})
			}
		})
		ui.Dynamic(func() {
			cs := conns.Get()
			if cs == nil {
				return
			}
			ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
				ui.Text(func() string { return i18n.T("welcome.optional") }).Style(s.FontSize(meta), s.TextColor(subtle))
				type item struct {
					id, icon string
					ok       *bool
				}
				var items []item
				for _, it := range []item{
					{"github", "brand-github", cs.Github},
					{"phone", "device-mobile", cs.Phone},
					{"chat", "message-circle", cs.Chat},
					{"e2b", "cloud-computing", cs.E2b},
				} {
					if it.ok != nil {
						items = append(items, it)
					}
				}
				for i := 0; i < len(items); i += 2 {
					ui.Row().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
						for j := i; j < i+2; j++ {
							if j >= len(items) {
								ui.Box().Style(s.Grow(1), s.Basis(0))
								continue
							}
							welcomeConnectorButton(app, items[j].id, items[j].icon, *items[j].ok)
						}
					})
				}
			})
		})
		if !env.Git {
			ui.Column().Style(s.Width(s.Fill), s.Gap(2), s.Align(s.Center)).Children(func() {
				ui.Text(func() string { return i18n.T("welcome.gitMissing") }).Style(
					s.FontSize(meta), s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
				)
				ui.Text(func() string { return i18n.T("welcome.gitFix") }).Style(
					s.Font(theme.MonoFont), s.FontSize(meta),
					s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
				)
			})
		}
	})
}

type welcomeTone int

const (
	welcomePrimary welcomeTone = iota
	welcomeNeutral
	welcomeSmall
)

func welcomeControlStyle(app *state.App) []s.Attr {
	return []s.Attr{
		s.BorderWidth(0.5),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		s.Hover(s.Background(s.Palette.SurfaceHover), s.BorderColor(s.Palette.Border)),
	}
}

func welcomeButton(app *state.App, key string, label func() string, tone welcomeTone, onClick func()) {
	height, pad := float32(28), float32(12)
	if tone == welcomeSmall {
		height, pad = 24, 8
	}
	btn := ui.Button(label).Key(key).OnClick(onClick)
	btn.Style(
		s.FontSize(welcomeType(app).Meta), s.FontWeight(s.Medium), s.Height(height), s.Padding(0, pad), s.Radius(8),
		s.Cursor(s.CursorPointer), s.NoShrink(true),
	)
	if tone == welcomePrimary {
		btn.Style(
			s.BorderWidth(0), s.Background(s.Palette.Accent), s.TextColor(s.Palette.AccentText),
			s.Hover(s.Background(s.Palette.AccentHover)),
		)
		return
	}
	btn.Style(welcomeControlStyle(app)...)
}

func welcomeConnectorButton(app *state.App, id, icon string, connected bool) {
	label := func() string { return i18n.T("welcome." + id) }
	btn := ui.ButtonBase().Key("welcome-connect:" + id).Label(label).OnClick(func() { feature.OpenConnectors(app, id) })
	btn.Style(welcomeControlStyle(app)...)
	btn.Style(
		s.Grow(1), s.Basis(0), s.MinWidth(0), s.Height(28), s.Padding(0, 12), s.Gap(8), s.Radius(8),
		s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
	).Children(func() {
		icons.Icon(icon).Style(
			s.Width(16), s.Height(16), s.NoShrink(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Text(label).Style(
			s.FontSize(welcomeType(app).Meta), s.FontWeight(s.Medium), s.SingleLine(true),
			s.TextColor(func() s.Color {
				if connected {
					return app.Palette.Get().Subtle
				}
				return app.Palette.Get().Ink
			}),
		)
		if connected {
			icons.Icon("check").Style(
				s.Width(14), s.Height(14), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Success }),
			)
		}
	})
}
