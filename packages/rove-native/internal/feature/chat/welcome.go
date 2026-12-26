package chat

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type welcomeEngine struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Login  string `json:"login"`
	SignIn string `json:"signIn"`
}

type welcomeStart struct {
	Repo    string `json:"repo"`
	Label   string `json:"label"`
	BaseRef string `json:"baseRef"`
	Engine  string `json:"engine"`
}

type welcomeEnv struct {
	Engines   []welcomeEngine `json:"engines"`
	SignedOut []welcomeEngine `json:"signedOut"`
	Git       bool            `json:"git"`
	Start     *welcomeStart   `json:"start"`
	Project   *string         `json:"project"`
}

type welcomeConnectors struct {
	Github *bool
	Phone  *bool
	Chat   *bool
	E2b    *bool
}

var welcomeRequest = func(app *state.App, ctx context.Context, op string, args any, out any) error {
	return app.Client.Request(ctx, op, args, out)
}

func welcomeFailure(err error) string {
	if errors.Is(err, bridge.ErrNotConnected) || strings.Contains(strings.ToLower(err.Error()), "not connected") {
		return i18n.Peek("welcome.offline")
	}
	return strings.Replace(i18n.Peek("welcome.failed"), "%s", err.Error(), 1)
}

type welcomeRequestFunc func(ctx context.Context, op string, args any, out any) error

func readWelcome(app *state.App, req welcomeRequestFunc) (welcomeEnv, welcomeConnectors, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	var env welcomeEnv
	if err := req(ctx, "welcome.env", nil, &env); err != nil {
		return env, welcomeConnectors{}, err
	}
	var conn welcomeConnectors
	var mu sync.Mutex
	var wg sync.WaitGroup
	wg.Add(4)
	go func() {
		defer wg.Done()
		var r struct {
			Status *struct {
				Account *string `json:"account"`
			} `json:"status"`
		}
		if req(ctx, "github.status", nil, &r) != nil || r.Status == nil {
			return
		}
		v := r.Status.Account != nil
		mu.Lock()
		conn.Github = &v
		mu.Unlock()
	}()
	go func() {
		defer wg.Done()
		var r struct {
			Phones []json.RawMessage `json:"phones"`
		}
		if req(ctx, "phone.list", nil, &r) != nil {
			return
		}
		v := len(r.Phones) > 0
		mu.Lock()
		conn.Phone = &v
		mu.Unlock()
	}()
	go func() {
		defer wg.Done()
		var r struct {
			Connectors []struct {
				Connected bool `json:"connected"`
			} `json:"connectors"`
		}
		if req(ctx, "connectors.chat", nil, &r) != nil || len(r.Connectors) == 0 {
			return
		}
		v := false
		for _, c := range r.Connectors {
			if c.Connected {
				v = true
				break
			}
		}
		mu.Lock()
		conn.Chat = &v
		mu.Unlock()
	}()
	go func() {
		defer wg.Done()
		var r struct {
			Key *string `json:"key"`
		}
		if req(ctx, "e2b.status", nil, &r) != nil {
			return
		}
		v := r.Key != nil && *r.Key != ""
		mu.Lock()
		conn.E2b = &v
		mu.Unlock()
	}()
	wg.Wait()
	return env, conn, nil
}

func welcomeType(app *state.App) theme.TypeScale {
	return theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
}

func welcomeOpenSettings(app *state.App, section string) {
	app.PageArg.Set(section)
	app.Page.Set("settings")
}

func welcomeOpenConnector(app *state.App, id string) {
	feature.OpenConnectors(app, id)
}

func Welcome(app *state.App) {
	welcomeView(app)
}

func welcomeView(app *state.App) {
	env := ui.NewSignal(&welcomeEnv{})
	loaded := ui.NewSignal(false)
	failed := ui.NewSignal("")
	attempt := ui.NewSignal(0)
	conns := ui.NewSignal(welcomeConnectors{})
	connsReady := ui.NewSignal(false)
	var gen atomic.Int64
	req := welcomeRequest
	ui.Effect(func() {
		_ = app.Conn.Get()
		_ = attempt.Get()
		my := gen.Add(1)
		go func() {
			e, cs, err := readWelcome(app, func(ctx context.Context, op string, args any, out any) error {
				return req(app, ctx, op, args, out)
			})
			app.Post(func() {
				if my != gen.Load() {
					return
				}
				if err != nil {
					failed.Set(welcomeFailure(err))
					loaded.Set(false)
					return
				}
				env.Set(&e)
				conns.Set(cs)
				connsReady.Set(true)
				loaded.Set(true)
				failed.Set("")
			})
		}()
	})
	ui.ScrollView().Style(s.Grow(1), s.Width(s.Fill), s.Height(s.Fill)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center)).Children(func() {
			ui.Column().Style(
				s.Width(520), s.MaxWidth(s.Percent(100)),
				s.PaddingTop(72), s.PaddingBottom(28), s.PaddingLeft(20), s.PaddingRight(20),
				s.Gap(16), s.Align(s.Center),
			).Children(func() {
				welcomePlate(app)
				ui.Column().Style(s.Gap(4), s.Align(s.Center)).Children(func() {
					ui.Text(func() string { return i18n.T("welcome.title") }).
						Role(ui.RoleHeading).Level(1).Style(
						s.FontSize(welcomeType(app).Title), s.FontWeight(s.Semibold), s.TextAlign(s.Center),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
					ui.Text(func() string { return i18n.T("welcome.body") }).Style(
						s.FontSize(welcomeType(app).Body), s.LineHeight(1.5), s.TextAlign(s.Center),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
				ui.Row().Style(s.Gap(12), s.Align(s.Center)).Children(func() {
					welcomeButton(app, "welcome-start-first",
						func() string { return i18n.T("welcome.start") }, func() {
							app.Page.Set("new-session")
						}, true)
				})
				ui.Show(func() bool { return !loaded.Get() }, func() {
					welcomePending(app, failed, attempt)
				}, func() {
					welcomeChecks(app, env, conns, connsReady)
				})
			})
		})
	})
}

func welcomePending(app *state.App, failed *ui.Signal[string], attempt *ui.Signal[int]) {
	ui.Dynamic(func() {
		msg := failed.Get()
		if msg == "" {
			ui.Box().Style(
				s.Width(s.Fill), s.Height(36), s.Radius(8),
				s.Background(func() s.Color { return app.Palette.Get().Inset }),
			)
			return
		}
		ui.Row().Style(s.Width(s.Fill), s.Height(36), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Text(func() string { return failed.Get() }).Style(
				s.FontSize(welcomeType(app).Meta), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
			)
			welcomeButton(app, "welcome-retry",
				func() string { return i18n.T("welcome.retry") }, func() {
					failed.Set("")
					attempt.Set(attempt.Peek() + 1)
				}, false)
		})
	})
}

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

func welcomeChecksFor(app *state.App, env welcomeEnv) []welcomeCheck {
	names := func(list []welcomeEngine) string {
		parts := make([]string, 0, len(list))
		for _, e := range list {
			parts = append(parts, e.Name)
		}
		return strings.Join(parts, ", ")
	}
	all := append(append([]welcomeEngine{}, env.Engines...), env.SignedOut...)
	installed := len(all) > 0
	signedIn := make([]welcomeEngine, 0, len(env.Engines))
	for _, e := range env.Engines {
		if e.Login != "unknown" {
			signedIn = append(signedIn, e)
		}
	}
	var firstLogin *welcomeEngine
	if len(env.SignedOut) > 0 {
		l := env.SignedOut[0]
		firstLogin = &l
	}
	engineLabel := i18n.T("welcome.engineMissing")
	if installed {
		engineLabel = fillList(i18n.T("welcome.engineFound"), names(all))
	}
	loginLabel := i18n.T("welcome.loginWaiting")
	loginFix := i18n.T("welcome.loginFix")
	if len(signedIn) > 0 {
		loginLabel = fillList(i18n.T("welcome.loginFound"), names(signedIn))
	} else if len(env.Engines) > 0 {
		loginLabel = fillList(i18n.T("welcome.loginUnknown"), names(env.Engines))
	} else if firstLogin != nil {
		loginLabel = fillList(i18n.T("welcome.loginMissing"), names(env.SignedOut))
	}
	if firstLogin != nil {
		loginFix = strings.Replace(i18n.T("welcome.loginFix"), "{name}", firstLogin.Name, 1)
	}
	engineFix := func() { welcomeOpenSettings(app, "engines") }
	var loginFixFn func()
	if firstLogin != nil {
		login := *firstLogin
		loginFixFn = func() { welcomeStartLogin(app, login) }
	}
	return []welcomeCheck{
		{OK: installed, Label: engineLabel, FixLabel: i18n.T("welcome.engineFix"), FixKey: "welcome-fix:engine", Fix: engineFix},
		{OK: len(env.Engines) > 0, Label: loginLabel, FixLabel: loginFix, FixKey: "welcome-fix:login", Fix: loginFixFn},
	}
}

func welcomeChecks(app *state.App, env *ui.Signal[*welcomeEnv], conns *ui.Signal[welcomeConnectors], connsReady *ui.Signal[bool]) {
	ui.Dynamic(func() {
		e := env.Get()
		cs := conns.Get()
		ready := connsReady.Get()
		checks := welcomeChecksFor(app, *e)
		next := -1
		for i, chk := range checks {
			if !chk.OK {
				next = i
				break
			}
		}
		ui.Column().Style(s.Width(s.Fill), s.Gap(16), s.Align(s.Start)).Children(func() {
			ui.Column().Style(
				s.Width(s.Fill), s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				s.Radius(12), s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			).Children(func() {
				for i, chk := range checks {
					idx := i
					ck := chk
					if i > 0 {
						ui.Box().Style(
							s.Width(s.Fill), s.Height(1),
							s.Background(func() s.Color { return app.Palette.Get().Line }),
						)
					}
					ui.Row().Style(
						s.Width(s.Fill), s.MinHeight(36), s.Padding(0, 16), s.Gap(8), s.Align(s.Center),
					).Children(func() {
						iconName := "close"
						if ck.OK {
							iconName = "check"
						}
						icons.Icon(iconName).Style(
							s.Width(14), s.Height(14), s.NoShrink(true),
							s.TextColor(func() s.Color {
								if ck.OK {
									return app.Palette.Get().Success
								}
								return app.Palette.Get().Warning
							}),
						)
						ui.Text(func() string { return ck.Label }).Style(
							s.FontSize(welcomeType(app).Meta), s.Grow(1), s.SingleLine(true),
							s.TextColor(func() s.Color {
								if ck.OK {
									return app.Palette.Get().Subtle
								}
								return app.Palette.Get().Ink
							}),
						)
						if idx == next && ck.Fix != nil {
							welcomeButton(app, ck.FixKey, func() string { return ck.FixLabel }, ck.Fix, false)
						}
					})
				}
			})
			if ready {
				ui.Column().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Start)).Children(func() {
					ui.Text(func() string { return i18n.T("welcome.optional") }).Style(
						s.FontSize(welcomeType(app).Meta),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
					ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Wrap(true)).Children(func() {
						items := []struct {
							id  string
							ok  *bool
							key string
						}{
							{"github", cs.Github, "welcome.github"},
							{"phone", cs.Phone, "welcome.phone"},
							{"chat", cs.Chat, "welcome.chat"},
							{"e2b", cs.E2b, "welcome.e2b"},
						}
						for _, item := range items {
							if item.ok == nil {
								continue
							}
							opt := item
							welcomeConnectorButton(app, opt.id, i18n.T(opt.key), *opt.ok)
						}
					})
				})
			}
			if !e.Git {
				ui.Column().Style(s.Width(s.Fill), s.Gap(2), s.Align(s.Start)).Children(func() {
					ui.Text(func() string { return i18n.T("welcome.gitMissing") }).Style(
						s.FontSize(welcomeType(app).Meta),
						s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
					)
					ui.Text(func() string { return i18n.T("welcome.gitFix") }).Style(
						s.Font("monospace"), s.FontSize(welcomeType(app).Meta),
						s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
					)
				})
			}
		})
	})
}

func welcomeButton(app *state.App, key string, label func() string, onClick func(), primary bool) ui.Element {
	btn := ui.Button(label).Key(key).OnClick(onClick)
	btn.Style(
		s.FontSize(welcomeType(app).Meta), s.FontWeight(s.Medium), s.Height(28), s.Padding(0, 12), s.Radius(8),
		s.Cursor(s.CursorPointer), s.BorderWidth(1),
	)
	if primary {
		btn.Style(
			s.BorderWidth(0), s.Background(s.Palette.Accent), s.TextColor(s.Palette.AccentText),
			s.Hover(s.Background(s.Palette.AccentHover)),
		)
	} else {
		btn.Style(
			s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Background(s.Transparent),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	}
	return btn
}

func welcomeConnectorButton(app *state.App, id, label string, connected bool) ui.Element {
	hovered := ui.NewSignal(false)
	row := ui.Row().Key("welcome-connect:" + id).Label(func() string { return label }).OnHover(hovered.Set)
	row.Focusable().Role(ui.RoleButton).OnClick(func() {
		welcomeOpenConnector(app, id)
	}).OnKey(func(ev ui.KeyEvent) bool {
		if ev.Mods == 0 && (ev.Key == ui.KeyEnter || ev.Key == ui.KeySpace) {
			welcomeOpenConnector(app, id)
			return true
		}
		return false
	})
	row.Style(
		s.Width(s.Percent(48)), s.Height(28), s.Padding(0, 12), s.Gap(8), s.Radius(8),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Align(s.Center), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).Children(func() {
		welcomeConnectorIcon(id).Style(
			s.Width(16), s.Height(16), s.NoShrink(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Text(func() string { return label }).Style(
			s.FontSize(welcomeType(app).Meta), s.Grow(1), s.SingleLine(true),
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
	return row
}

func welcomeStartLogin(app *state.App, login welcomeEngine) {
	command := strings.TrimSpace(login.SignIn)
	if command == "" {
		command = login.ID
	}
	req := welcomeRequest
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var opened struct {
			TaskID string `json:"taskId"`
		}
		if err := req(app, ctx, "task.openScratch", map[string]any{}, &opened); err != nil || opened.TaskID == "" {
			return
		}
		if err := req(app, ctx, "tab.new", map[string]any{
			"taskId": opened.TaskID, "kind": "shell", "own": true, "type": command,
		}, &struct{}{}); err != nil {
			return
		}
		app.Post(func() {
			app.Select(opened.TaskID)
			app.RefreshTasks()
		})
	}()
}
