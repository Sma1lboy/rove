package shell

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
	"sync"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

type engineOption struct {
	ID   string
	Name string
}

type newSessionState struct {
	open    *ui.Signal[bool]
	repo    *ui.Signal[string]
	prompt  *ui.Signal[string]
	engine  *ui.Signal[string]
	engines *ui.Signal[[]engineOption]
	repos   *ui.Signal[[]string]
	err     *ui.Signal[string]
	busy    *ui.Signal[bool]
}

var (
	nsMu    sync.Mutex
	nsByApp = map[*state.App]*newSessionState{}
)

func newSessionFor(app *state.App, c *ui.Context) *newSessionState {
	nsMu.Lock()
	defer nsMu.Unlock()
	if ns := nsByApp[app]; ns != nil {
		return ns
	}
	ns := &newSessionState{
		open:   ui.NewSignal(false),
		repo:   ui.NewSignal(""),
		prompt: ui.NewSignal(""),
		engine: ui.NewSignal(""),
		engines: ui.NewSignalFunc([]engineOption(nil), func(a, b []engineOption) bool {
			if len(a) != len(b) {
				return false
			}
			for i := range a {
				if a[i] != b[i] {
					return false
				}
			}
			return true
		}),
		repos: ui.NewSignalFunc([]string(nil), func(a, b []string) bool {
			if len(a) != len(b) {
				return false
			}
			for i := range a {
				if a[i] != b[i] {
					return false
				}
			}
			return true
		}),
		err:  ui.NewSignal(""),
		busy: ui.NewSignal(false),
	}
	nsByApp[app] = ns
	return ns
}

// OpenNewSession opens the new-session composer seeded with a workspace path ("" for ungrouped).
func OpenNewSession(app *state.App, repo string) {
	nsMu.Lock()
	ns := nsByApp[app]
	nsMu.Unlock()
	if ns == nil {
		return
	}
	ns.repo.Set(repo)
	ns.err.Set("")
	ns.busy.Set(false)
	ns.open.Set(true)
	ns.refresh(app)
}

func (ns *newSessionState) refresh(app *state.App) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var repos struct {
			Repos []string `json:"repos"`
		}
		if err := app.Client.Request(ctx, "repos.list", map[string]any{}, &repos); err == nil {
			app.Post(func() { ns.repos.Set(repos.Repos) })
		}
		var reply struct {
			Engines   []struct{ ID, Name string } `json:"engines"`
			Preferred string                      `json:"preferred"`
		}
		if err := app.Client.Request(ctx, "engines.list", map[string]any{"all": true}, &reply); err == nil {
			options := make([]engineOption, 0, len(reply.Engines))
			for _, e := range reply.Engines {
				if e.ID != "" {
					options = append(options, engineOption{ID: e.ID, Name: e.Name})
				}
			}
			app.Post(func() {
				ns.engines.Set(options)
				if ns.engine.Peek() == "" && reply.Preferred != "" {
					ns.engine.Set(reply.Preferred)
				}
			})
		}
	}()
}

func deriveTitle(prompt string) string {
	line := ""
	for _, l := range strings.Split(prompt, "\n") {
		if strings.TrimSpace(l) != "" {
			line = strings.TrimSpace(l)
			break
		}
	}
	runes := []rune(line)
	if len(runes) > 48 {
		return strings.TrimRight(string(runes[:48]), " ") + "…"
	}
	return line
}

func newSessionError(err error) string {
	var api *bridge.APIError
	if errors.As(err, &api) {
		if api.Code == "NOT_CONNECTED" {
			return i18n.T("shell.notConnected")
		}
		if api.Message != "" {
			return api.Message
		}
	}
	return err.Error()
}

func (ns *newSessionState) submit(app *state.App) {
	if ns.busy.Peek() {
		return
	}
	prompt := strings.TrimSpace(ns.prompt.Peek())
	if prompt == "" {
		return
	}
	repo := ns.repo.Peek()
	engine := ns.engine.Peek()
	ns.busy.Set(true)
	ns.err.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		var taskID string
		var err error
		if repo == "" {
			args := map[string]any{"title": deriveTitle(prompt)}
			if engine != "" {
				args["engine"] = engine
			}
			var created struct {
				TaskID string `json:"taskId"`
			}
			err = app.Client.Request(ctx, "task.openScratch", args, &created)
			if err == nil {
				taskID = created.TaskID
				tabArgs := map[string]any{"taskId": taskID, "kind": "engine", "prompt": prompt}
				if engine != "" {
					tabArgs["engine"] = engine
				}
				err = app.Client.Request(ctx, "tab.new", tabArgs, nil)
			}
		} else {
			args := map[string]any{"repo": repo, "prompt": prompt}
			if engine != "" {
				args["engine"] = engine
			}
			var created struct {
				TaskID string `json:"taskId"`
			}
			err = app.Client.Request(ctx, "task.create", args, &created)
			taskID = created.TaskID
		}
		app.Post(func() {
			ns.busy.Set(false)
			if err != nil {
				ns.err.Set(newSessionError(err))
				return
			}
			ns.prompt.Set("")
			ns.open.Set(false)
			if taskID != "" {
				app.Select(taskID)
			}
		})
	}()
}

func newSessionDialog(app *state.App, c *ui.Context) {
	ns := newSessionFor(app, c)
	ui.Dialog(ns.open, func(panel ui.Element) {
		panel.Label(func() string { return i18n.T("shell.newTask") }).Style(
			s.Width(620), s.MaxWidth(s.Percent(100)), s.Padding(24), s.Gap(16), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
			ui.Text(func() string { return i18n.T("shell.newTask") }).Style(
				s.FontSize(16), s.FontWeight(s.Semibold), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			iconButton(app, "new-session-close", "close",
				func() string { return i18n.T("shell.close") }, nil,
				func() { ns.open.Set(false) })
		})
		ui.Column().Style(s.Width(s.Fill), s.Gap(12)).Children(func() {
			ta := ui.TextAreaBase(ns.prompt)
			ta.Lines(3, 8).
				Placeholder(func() string { return i18n.T("shell.newSessionPlaceholder") }).
				OnTextKey(func(k ui.TextKey) bool {
					if k.Key == ui.KeyEnter && k.Mods == ui.Cmd {
						ns.submit(app)
						return true
					}
					return false
				}).
				Style(
					s.Width(s.Fill), s.MinHeight(88), s.Padding(10, 12), s.Radius(8),
					s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
					s.Focused(s.BorderColor(s.Palette.Focus)),
					s.Background(func() s.Color { return app.Palette.Get().Inset }),
					s.FontSize(13), s.LineHeight(1.4),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					s.PlaceholderColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			ta.Label(func() string { return i18n.T("shell.newSessionPlaceholder") }).Key("new-session-prompt")
			ta.Focus()
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
				chip := func(key string, text func() string, build func(m *ui.Menu)) {
					ui.Row().Style(
						s.Height(32), s.Padding(0, 10), s.Radius(8), s.Gap(6), s.Align(s.Center),
						s.Cursor(s.CursorPointer),
						s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
						s.Background(func() s.Color { return app.Palette.Get().Inset }),
					).PopoverMenuButton(build).Key(key).Role(ui.RoleButton).Label(text).Children(func() {
						ui.Text(text).Style(
							s.FontSize(12), s.SingleLine(true), s.MaxWidth(220),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						)
						ui.Box().Style(s.Grow(1))
						icons.Icon("chevron-down").Style(s.Width(12), s.Height(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
					})
				}
				repoText := func() string {
					repo := ns.repo.Get()
					if repo == "" {
						return i18n.T("shell.noFolder")
					}
					return filepath.Base(repo)
				}
				chip("new-session-repo", repoText, func(m *ui.Menu) {
					m.Item(i18n.T("shell.noFolder")).Checked(ns.repo.Get() == "").OnClick(func() { ns.repo.Set("") })
					if len(ns.repos.Get()) > 0 {
						m.Separator()
						for _, path := range ns.repos.Get() {
							p := path
							m.Item(filepath.Base(p)).Subtitle(p).Checked(ns.repo.Get() == p).OnClick(func() { ns.repo.Set(p) })
						}
					}
				})
				engineText := func() string {
					id := ns.engine.Get()
					if id == "" {
						return i18n.T("shell.engine")
					}
					for _, e := range ns.engines.Get() {
						if e.ID == id {
							if e.Name != "" {
								return e.Name
							}
							return e.ID
						}
					}
					return id
				}
				chip("new-session-engine", engineText, func(m *ui.Menu) {
					for _, e := range ns.engines.Get() {
						opt := e
						name := opt.Name
						if name == "" {
							name = opt.ID
						}
						m.Item(name).Checked(ns.engine.Get() == opt.ID).OnClick(func() { ns.engine.Set(opt.ID) })
					}
				})
			})
			ui.Show(func() bool { return ns.err.Get() != "" }, func() {
				ui.Text(func() string { return ns.err.Get() }).Role(ui.RoleAlert).Style(
					s.FontSize(12), s.Wrap(true),
					s.TextColor(func() s.Color {
						p := app.Palette.Get()
						return p.Error.Mix(p.Ink, 0.15)
					}),
				)
			}, func() {})
			ui.Row().Style(s.Width(s.Fill), s.Justify(s.End), s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Button(func() string { return i18n.T("shell.cancel") }).Key("new-session-cancel").
					OnClick(func() { ns.open.Set(false) }).
					Style(
						s.Height(32), s.Padding(0, 16), s.Radius(8), s.FontSize(12), s.FontWeight(s.Medium),
						s.Background(func() s.Color { return app.Palette.Get().Inset }),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
						s.Hover(s.Background(s.Palette.SurfacePressed), s.BorderColor(s.Palette.BorderStrong)),
					)
				ui.Button(func() string { return i18n.T("shell.start") }).Key("new-session-send").
					Disabled(func() bool { return ns.busy.Get() || strings.TrimSpace(ns.prompt.Get()) == "" }).
					OnClick(func() { ns.submit(app) }).
					Style(
						s.Height(32), s.Padding(0, 16), s.Radius(8), s.FontSize(12), s.FontWeight(s.Medium),
						s.Background(func() s.Color { return app.Palette.Get().Accent }),
						s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
						s.BorderWidth(0),
						s.Hover(s.Background(s.Palette.AccentHover)),
					)
			})
		})
	})
}
