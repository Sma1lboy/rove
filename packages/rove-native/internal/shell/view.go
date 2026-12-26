package shell

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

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
		st := loadLayout()
		sidebarWidth := ui.NewSignal(st.SidebarWidth)
		panelWidth := ui.NewSignal(st.PanelWidth)
		persistLayout(c, sidebarWidth, panelWidth)
		bar := ui.NewSignal(c.TitleBar().Peek())
		ui.WatchFunc(func() ui.TitleBar { return c.TitleBar().Get() }, func(v, _ ui.TitleBar) {
			bar.Set(v)
		}, func(a, b ui.TitleBar) bool { return a == b })
		ui.Column().Style(
			s.Width(s.Fill), s.Height(s.Fill),
			s.Direction(s.Horizontal),
			s.Background(s.Palette.Background),
		).Children(func() {
			ui.Split(sidebarWidth, func() {
				sidebar(app, reg, bar)
			}, func() {
				workspace(app, reg, panelWidth, bar)
			}).Gap(0).
				Collapsed(func() bool { return !app.SidebarOpen.Get() }).
				Reset(sidebarDefaultWidth).
				Limits(ui.SplitLimits{FirstMin: sidebarMinWidth, FirstMax: sidebarMaxWidth}).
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

func headerHeight(bar ui.TitleBar) float32 { return max(float32(44), bar.Height) }

func sidebarStripHeight(bar ui.TitleBar) float32 {
	if bar.Height == 0 {
		return 0
	}
	return max(float32(36), bar.Bottom)
}

func sidebarStripLeft(bar ui.TitleBar) float32 {
	return max(float32(72), bar.Left) + 8
}

func workspaceHeaderLeft(bar ui.TitleBar) float32 {
	if bar.Height == 0 {
		return 8
	}
	return max(float32(72), bar.Left) + 8
}

func workspaceHeaderRight(bar ui.TitleBar) float32 {
	if bar.Right > 0 {
		return bar.Right + 4
	}
	return 4
}

func iconButton(app *state.App, key, iconName string, label func() string, active func() bool, onClick func()) ui.Element {
	return iconButtonSize(app, key, iconName, label, active, onClick, 16)
}

func iconButtonSize(app *state.App, key, iconName string, label func() string, active func() bool, onClick func(), size float32) ui.Element {
	hovered := ui.NewSignal(false)
	isActive := func() bool { return active != nil && active() }
	return ui.Box().Style(
		s.Width(28), s.Height(28), s.Radius(999),
		s.Align(s.Center), s.Justify(s.Center),
		s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if isActive() {
				return p.AccentSoft
			}
			if hovered.Get() {
				return p.Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).OnClick(onClick).
		Key(key).Role(ui.RoleButton).Label(label).Tooltip(label).Children(func() {
		icons.Icon(iconName).Style(
			s.Width(size), s.Height(size),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if isActive() {
					return p.Accent.Mix(p.Ink, 0.15)
				}
				if hovered.Get() {
					return p.Ink
				}
				return p.Subtle
			}),
		)
	})
}

func sidebar(app *state.App, reg *feature.Registry, bar *ui.Signal[ui.TitleBar]) {
	ui.Column().Style(
		s.Width(s.Fill), s.Height(s.Fill),
		s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
		s.BorderWidth(0, 1, 0, 0),
		s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		sidebarHeader(app, bar)
		pageNav(app, reg)
		ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			for _, slot := range reg.Sidebar() {
				slot.View(app, reg)
			}
		})
		footer(app)
	})
}

func sidebarHeader(app *state.App, bar *ui.Signal[ui.TitleBar]) {
	wordmark := func(text string, accent bool) {
		ui.Text(text).Style(
			s.Font("monospace"), s.FontSize(14), s.FontWeight(s.Bold), s.SingleLine(true),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if accent {
					return p.Accent
				}
				return p.Ink
			}),
		)
	}
	collapse := func() ui.Element {
		return iconButton(app, "sidebar-collapse", "layout-sidebar",
			func() string { return i18n.T("shell.sidebarCollapse") }, nil,
			func() { app.SidebarOpen.Set(false) })
	}
	hidden := func() bool { return bar.Get().Height > 0 }
	ui.Show(hidden, func() {
		ui.Row().Style(
			s.Width(s.Fill), s.Align(s.Start), s.PaddingTop(8),
			s.Height(func() float32 { return sidebarStripHeight(bar.Get()) }),
			s.PaddingLeft(func() float32 { return sidebarStripLeft(bar.Get()) }),
		).DragWindow().Children(func() {
			collapse()
		})
	}, func() {})
	ui.Row().Style(
		s.Width(s.Fill), s.Align(s.Center), s.Gap(8), s.PaddingLeft(16), s.PaddingRight(10),
		s.Height(func() float32 {
			if hidden() {
				return 32
			}
			return 44
		}),
		s.PaddingTop(func() float32 {
			if hidden() {
				return 4
			}
			return 0
		}),
		s.PaddingBottom(func() float32 {
			if hidden() {
				return 8
			}
			return 0
		}),
	).DragWindow().Children(func() {
		wordmark("[", true)
		wordmark("rove", false)
		wordmark("]", true)
		ui.Box().Style(s.Grow(1))
		ui.Show(func() bool { return !hidden() }, func() {
			collapse()
		}, func() {})
	})
}

func pageNav(app *state.App, reg *feature.Registry) {
	def := reg.DefaultPage()
	pages := make([]feature.Page, 0, len(reg.Pages()))
	for _, page := range reg.Pages() {
		if page.ID != def {
			pages = append(pages, page)
		}
	}
	if len(pages) == 0 {
		return
	}
	ui.Column().Style(s.Width(s.Fill), s.Padding(0, 8, 8, 8)).Children(func() {
		for _, page := range pages {
			p := page
			title := func() string {
				if p.Title != nil {
					return p.Title()
				}
				return p.ID
			}
			active := func() bool { return app.Page.Get() == p.ID }
			hovered := ui.NewSignal(false)
			iconName := p.Icon
			if iconName == "" {
				iconName = "file"
			}
			ui.Row().Style(
				s.Height(32), s.Width(s.Fill), s.Radius(8), s.Padding(0, 8), s.Gap(8), s.Align(s.Center),
				s.Cursor(s.CursorPointer),
				s.Background(func() s.Color {
					pal := app.Palette.Get()
					if active() {
						return pal.Menu
					}
					if hovered.Get() {
						return pal.Hover
					}
					return s.Transparent
				}),
			).OnHover(hovered.Set).OnClick(func() { app.Page.Set(p.ID) }).
				Key("page:" + p.ID).Role(ui.RoleButton).Label(title).Children(func() {
				icons.Icon(iconName).Style(
					s.Width(16), s.Height(16),
					s.TextColor(func() s.Color {
						pal := app.Palette.Get()
						if active() || hovered.Get() {
							return pal.Ink
						}
						return pal.Muted
					}),
				)
				ui.Text(title).Style(
					s.FontSize(13), s.Grow(1), s.SingleLine(true),
					s.TextColor(func() s.Color {
						pal := app.Palette.Get()
						if active() || hovered.Get() {
							return pal.Ink
						}
						return pal.Muted
					}),
				)
			})
		}
	})
}

func footer(app *state.App) {
	ui.Row().Style(
		s.Height(36), s.Width(s.Fill), s.Padding(0, 16), s.Align(s.Center), s.Gap(8),
		s.BorderWidth(1, 0, 0, 0), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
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

func workspace(app *state.App, reg *feature.Registry, panelWidth *ui.Signal[float32], bar *ui.Signal[ui.TitleBar]) {
	panels := reg.Panels()
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		ui.Show(func() bool { return !app.SidebarOpen.Get() }, func() {
			workspaceBar(app, panels, bar)
		}, func() {})
		ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			if len(panels) == 0 {
				mainPane(app, reg, panels, bar)
				return
			}
			ui.Split(panelWidth, func() {
				mainPane(app, reg, panels, bar)
			}, func() {
				panelPane(app, reg, panels)
			}).Second().
				Collapsed(func() bool {
					_, ok := reg.Panel(app.RightPanel.Get())
					return !ok
				}).
				Reset(panelDefaultWidth).
				Limits(ui.SplitLimits{SecondMin: panelMinWidth, SecondMax: panelMaxWidth}).
				Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill))
		})
	})
}

func panelButtons(app *state.App, panels []feature.Panel) {
	for _, panel := range panels {
		p := panel
		label := func() string {
			if p.Title != nil {
				return p.Title()
			}
			return p.ID
		}
		iconName := p.Icon
		if iconName == "" {
			iconName = "layout-sidebar-right"
		}
		active := func() bool { return app.RightPanel.Get() == p.ID }
		iconButton(app, "panel:"+p.ID, iconName, label, active, func() {
			if app.RightPanel.Peek() == p.ID {
				app.RightPanel.Set("")
			} else {
				app.RightPanel.Set(p.ID)
			}
		})
	}
}

func workspaceBar(app *state.App, panels []feature.Panel, bar *ui.Signal[ui.TitleBar]) {
	ui.Row().Style(
		s.Width(s.Fill), s.Gap(2), s.Align(s.Center),
		s.Height(func() float32 { return headerHeight(bar.Get()) }),
		s.PaddingLeft(func() float32 { return workspaceHeaderLeft(bar.Get()) }),
		s.PaddingRight(func() float32 { return workspaceHeaderRight(bar.Get()) }),
	).DragWindow().Children(func() {
		iconButton(app, "sidebar-expand", "layout-sidebar",
			func() string { return i18n.T("shell.sidebarExpand") }, nil,
			func() { app.SidebarOpen.Set(true) })
		ui.Box().Style(s.Grow(1))
		panelButtons(app, panels)
	})
}

func mainPane(app *state.App, reg *feature.Registry, panels []feature.Panel, bar *ui.Signal[ui.TitleBar]) {
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		for _, page := range reg.Pages() {
			p := page
			ui.Show(func() bool { return activePage(app, reg) == p.ID }, func() {
				p.View(app, reg)
			}, func() {})
		}
		ui.Show(func() bool { return app.SidebarOpen.Get() && len(panels) > 0 }, func() {
			ui.Row().Style(
				s.Position(s.Absolute), s.Top(8), s.Left(0), s.Right(0), s.ZIndex(10),
				s.Justify(s.End), s.Gap(2),
				s.PaddingRight(func() float32 { return workspaceHeaderRight(bar.Get()) }),
			).Children(func() {
				panelButtons(app, panels)
			})
		}, func() {})
	})
}

func panelPane(app *state.App, reg *feature.Registry, panels []feature.Panel) {
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
		s.BorderWidth(0, 0, 0, 1),
		s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		for _, panel := range panels {
			p := panel
			title := func() string {
				if p.Title != nil {
					return p.Title()
				}
				return p.ID
			}
			ui.Show(func() bool { return app.RightPanel.Get() == p.ID }, func() {
				ui.Row().Style(
					s.Height(40), s.Width(s.Fill), s.Padding(0, 4, 8, 8), s.Gap(2), s.Align(s.Center),
				).Children(func() {
					ui.Text(title).Style(
						s.FontSize(12), s.Grow(1), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
					iconButtonSize(app, "panel-close:"+p.ID, "close",
						func() string { return i18n.T("shell.panelClose") }, nil,
						func() { app.RightPanel.Set("") }, 14)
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
