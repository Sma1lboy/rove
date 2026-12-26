package shell

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/command"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func View(app *state.App, reg *feature.Registry) func() {
	return func() {
		c := ui.Current()
		app.Attach(c)
		watchTheme(app, c)
		hookShortcuts(app, reg)
		sidebarWidth := ui.NewSignal[float32](280)
		panelWidth := ui.NewSignal[float32](360)
		ui.Column().Style(
			s.Width(s.Fill), s.Height(s.Fill),
			s.Direction(s.Horizontal),
			s.Background(s.Palette.Background),
		).Children(func() {
			ui.Split(sidebarWidth, func() {
				sidebar(app, reg)
			}, func() {
				workspace(app, reg, panelWidth)
			}).Gap(0).
				Collapsed(func() bool { return !app.SidebarOpen.Get() }).
				Reset(280).
				Style(s.Width(s.Fill), s.Height(s.Fill))
			commandPalette(app, reg)
		})
		app.Start()
	}
}

func hookShortcuts(app *state.App, reg *feature.Registry) {
	for _, cmd := range reg.Commands() {
		if cmd.Shortcut.IsZero() {
			continue
		}
		c := cmd
		ui.Shortcut(c.Shortcut.Mods, c.Shortcut.Key, func() { c.Run(app) })
	}
}

func commandPalette(app *state.App, reg *feature.Registry) {
	pal := command.NewState()
	pal.Open = app.PaletteOpen
	pal.Label = i18n.Peek("shell.paletteLabel")
	pal.Placeholder = i18n.Peek("shell.palettePlaceholder")
	pal.EmptyText = i18n.Peek("shell.paletteEmpty")
	items := func() []command.Item {
		out := make([]command.Item, 0, len(reg.Commands()))
		for _, cmd := range reg.Commands() {
			title := cmd.ID
			if cmd.Title != nil {
				title = cmd.Title()
			}
			out = append(out, command.Item{
				ID:       cmd.ID,
				Title:    title,
				Keywords: cmd.Keywords,
				Shortcut: cmd.Shortcut,
			})
		}
		return out
	}
	command.Palette(pal, items, func(id string) {
		if cmd, ok := reg.Command(id); ok {
			cmd.Run(app)
		}
	})
}

func watchTheme(app *state.App, c *ui.Context) {
	var (
		lastPal  *theme.Palettes
		lastMode string
	)
	apply := func() {
		pals := app.Palettes.Peek()
		mode := app.Prefs.Peek().ThemeMode
		if mode == "" {
			mode = "auto"
		}
		palChanged := lastPal == nil || *lastPal != pals
		modeChanged := mode != lastMode
		active := theme.Active(pals, mode, c.Theme().Dark)
		if mode == "auto" {
			if palChanged || modeChanged {
				c.SetThemes(theme.MyGoTheme(pals.Light), theme.MyGoTheme(pals.Dark))
			}
		} else if palChanged || modeChanged {
			c.SetTheme(theme.MyGoTheme(active))
		}
		stored := pals
		lastPal = &stored
		lastMode = mode
		app.Palette.Set(active)
	}
	ui.WatchFunc(func() struct{} {
		app.Palettes.Get()
		mode := app.Prefs.Get().ThemeMode
		if mode == "" || mode == "auto" {
			_ = c.Theme().Dark
		}
		return struct{}{}
	}, func(struct{}, struct{}) { apply() }, nil)
}

func sidebar(app *state.App, reg *feature.Registry) {
	ui.Column().Style(
		s.Width(s.Fill), s.Height(s.Fill),
		s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
		s.BorderWidth(0, 1, 0, 0),
		s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		ui.Row().Style(s.Height(44), s.Width(s.Fill), s.Padding(0, 16), s.Align(s.Center), s.Gap(8)).Children(func() {
			ui.Text(func() string {
				c := app.Conn.Get()
				if c.Hello != nil && c.Hello.Name != "" {
					return c.Hello.Name
				}
				if c.Hello != nil && c.Hello.Host != "" {
					return c.Hello.Host
				}
				return i18n.T("app.name")
			}).Style(
				s.Font("monospace"), s.FontSize(13), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
		ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			for _, slot := range reg.Sidebar() {
				slot.View(app, reg)
			}
		})
		footer(app)
	})
}

func footer(app *state.App) {
	ui.Row().Style(
		s.Height(36), s.Width(s.Fill), s.Padding(0, 16), s.Align(s.Center), s.Gap(8),
		s.BorderWidth(1, 0, 0, 0), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		ui.Box().Style(
			s.Width(8), s.Height(8), s.Radius(4),
			s.Background(func() s.Color {
				p := app.Palette.Get()
				switch app.Conn.Get().Status {
				case state.Open:
					return p.Success
				case state.Retrying:
					return p.Warning
				case state.SignedOut:
					return p.Error
				default:
					return p.Muted
				}
			}),
		)
		ui.Text(func() string { return connLabel(app.Conn.Get()) }).Style(
			s.FontSize(12), s.Grow(1), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	})
}

func connLabel(c state.Conn) string {
	switch c.Status {
	case state.Open:
		return i18n.T("conn.open")
	case state.Retrying:
		return i18n.T("conn.retrying")
	case state.SignedOut:
		return i18n.T("conn.signedOut")
	default:
		return i18n.T("conn.connecting")
	}
}

func activePage(app *state.App, reg *feature.Registry) string {
	if id := app.Page.Get(); id != "" {
		return id
	}
	return reg.DefaultPage()
}

func workspace(app *state.App, reg *feature.Registry, panelWidth *ui.Signal[float32]) {
	if len(reg.Panels()) == 0 {
		mainPane(app, reg)
		return
	}
	ui.Split(panelWidth, func() {
		mainPane(app, reg)
	}, func() {
		panelPane(app, reg)
	}).Second().
		Collapsed(func() bool {
			_, ok := reg.Panel(app.RightPanel.Get())
			return !ok
		}).
		Reset(360).
		Style(s.Width(s.Fill), s.Height(s.Fill))
}

func mainPane(app *state.App, reg *feature.Registry) {
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Background(s.Palette.Background),
	).Children(func() {
		for _, page := range reg.Pages() {
			p := page
			ui.Show(func() bool { return activePage(app, reg) == p.ID }, func() {
				p.View(app, reg)
			}, func() {})
		}
	})
}

func panelPane(app *state.App, reg *feature.Registry) {
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		for _, panel := range reg.Panels() {
			p := panel
			ui.Show(func() bool { return app.RightPanel.Get() == p.ID }, func() {
				ui.Row().Style(
					s.Height(36), s.Width(s.Fill), s.Padding(0, 12), s.Gap(8), s.Align(s.Center),
					s.BorderWidth(0, 0, 1, 0),
					s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
				).Children(func() {
					if p.Icon != "" {
						icons.Icon(p.Icon).Style(
							s.Width(16), s.Height(16),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					}
					ui.Text(func() string {
						if p.Title != nil {
							return p.Title()
						}
						return p.ID
					}).Style(
						s.FontSize(13), s.FontWeight(s.Medium), s.Grow(1), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
				})
				ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
					p.View(app, reg)
				})
			}, func() {})
		}
	})
}

func Fatal(message string) func() {
	return func() {
		ui.Column().Style(
			s.Width(s.Fill), s.Height(s.Fill), s.Align(s.Center), s.Justify(s.Center), s.Gap(10), s.Padding(32),
		).Children(func() {
			ui.Text(func() string { return i18n.T("shell.launchTitle") }).Style(
				s.FontSize(18), s.FontWeight(s.Semibold), s.TextColor(s.Palette.Text),
			)
			ui.Text(message).Style(
				s.Font("monospace"), s.FontSize(13), s.MaxWidth(640), s.TextAlign(s.Center),
				s.TextColor(s.Palette.TextMuted),
			)
			ui.Text(func() string { return i18n.T("shell.launchHint") }).Style(
				s.FontSize(13), s.MaxWidth(560), s.TextAlign(s.Center),
				s.TextColor(s.Palette.TextMuted),
			)
		})
	}
}
