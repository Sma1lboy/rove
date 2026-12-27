package shell

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/feature/bots"
	wksp "rove-native/internal/feature/workspace"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/keys"
	"rove-native/internal/kit"
	"rove-native/internal/meter"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

// PanelButtons is the launcher the workspace's tab strip ends with.
func PanelButtons(app *state.App, reg *feature.Registry, bot bool) {
	ui.Row().Style(s.Gap(2), s.Align(s.Center), s.NoShrink(true)).Children(func() {
		botButton := func(key, icon, label string, click func(id string)) {
			kit.IconButton(app, kit.IconButtonProps{
				Key: key, Icon: icon,
				Label: func() string { return i18n.T(label) },
				OnClick: func() {
					if id := app.Selected.Peek(); id != "" {
						click(id)
					}
				},
			})
		}
		if bot {
			botButton("panel:new-conversation", "message-plus", "bots.newConversation", func(id string) { bots.OpenNewConversation(app, id) })
			kit.IconButton(app, kit.IconButtonProps{Key: "panel:bot", Icon: "mood-smile", Label: func() string { return i18n.T("bots.group") }, Active: func() bool { return app.RightPanel.Get() == "bot" }, OnClick: func() {
				if id := app.Selected.Peek(); id != "" {
					bots.OpenBot(app, id)
				}
			}})
		} else {
			shown, on, toggle := wksp.ChatToggle(app)
			ui.Show(shown, func() {
				kit.IconButton(app, kit.IconButtonProps{Key: "panel:chat", Icon: "message-circle", Label: func() string { return i18n.T("shell.panelChat") }, Active: on, OnClick: toggle})
			}, func() {})
		}
		panels := reg.Panels()
		order := []string{"context", "files", "changes", "browser"}
		if bot {
			order = []string{"files", "browser"}
		}
		seen := map[string]bool{"session-info": true, "chat": true, "bot": true, "changes": bot, "context": bot, "doc": true} // a document opens from the Files panel
		render := func(p feature.Panel) {
			seen[p.ID] = true
			iconName := p.Icon
			switch p.ID {
			case "files":
				iconName = "folder"
			case "changes":
				iconName = "file-diff"
			case "browser":
				iconName = "world"
			}
			if iconName == "" {
				iconName = "layout-sidebar-right"
			}
			button := kit.IconButtonProps{Key: "panel:" + p.ID, Icon: iconName, Label: panelTitle(p), Active: func() bool { return app.RightPanel.Get() == p.ID }, OnClick: func() {
				if app.RightPanel.Peek() == p.ID {
					app.RightPanel.Set("")
				} else {
					app.RightPanel.Set(p.ID)
				}
			}}
			if p.Meter != nil {
				meterRing(app, p.Meter(app, reg), &button)
			}
			kit.IconButton(app, button)
		}
		for _, id := range order {
			for _, panel := range panels {
				if panel.ID == id {
					render(panel)
				}
			}
		}
		for _, panel := range panels {
			if !seen[panel.ID] {
				render(panel)
			}
		}
		if bot {
			kit.IconButton(app, kit.IconButtonProps{Key: "panel:add-group", Icon: "users-plus", Label: func() string { return i18n.T("bots.addToGroup") }, OnClick: func() { bots.OpenNewGroup(app) }})
		}
	})
}

func panelTitle(p feature.Panel) func() string {
	return func() string {
		if p.Title != nil {
			return p.Title()
		}
		return p.ID
	}
}

func panelPane(app *state.App, reg *feature.Registry, panels []feature.Panel, expanded *ui.Signal[bool], bar *ui.Signal[ui.TitleBar]) {
	sz := kit.Type(app)
	root := ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
		s.BorderWidth(0, 0, 0, 1),
		s.BorderColor(func() s.Color {
			if expanded.Get() {
				return s.Transparent
			}
			return app.Palette.Get().LineFaint
		}),
	).Children(func() {
		for _, p := range panels {
			ui.Show(func() bool { return app.RightPanel.Get() == p.ID }, func() {
				if !p.Bare {
					ui.Row().Style(
						s.Width(s.Fill), s.PaddingTop(8), s.PaddingBottom(8), s.Gap(2), s.Align(s.Center), s.NoShrink(true),
						s.PaddingRight(func() float32 { return 4 + bar.Get().Right }),
						s.PaddingLeft(func() float32 {
							if expanded.Get() && !app.SidebarOpen.Get() {
								return collapsedInset(bar.Get()) - splitMinPane
							}
							return 8
						}),
					).DragWindow().Children(func() {
						ui.Text(panelTitle(p)).Style(
							s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						)
						kit.IconButton(app, kit.IconButtonProps{
							Key: "panel-expand:" + p.ID, IconSize: 14,
							IconName: func() string {
								if expanded.Get() {
									return "collapse"
								}
								return "expand"
							},
							Label: func() string {
								if expanded.Get() {
									return i18n.T("shell.panelCollapse")
								}
								return i18n.T("shell.panelExpand")
							},
							OnClick: func() { expanded.Set(!expanded.Peek()) },
						})
						kit.IconButton(app, kit.IconButtonProps{
							Key: "panel-close:" + p.ID, IconSize: 14, Icon: "close",
							Label:   func() string { return i18n.T("shell.panelClose") },
							OnClick: func() { app.RightPanel.Set("") },
						})
					})
				}
				ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
					p.View(app, reg)
				})
			}, func() {})
		}
	})
	keys.TrackSurface(app, keys.SurfaceFiles, root)
}

// meterRing makes a panel button show its icon until it has a reading, then the ring.
func meterRing(app *state.App, read func() (float64, string, bool), button *kit.IconButtonProps) {
	title, iconName := button.Label, button.Icon
	button.Label = func() string {
		if _, text, ok := read(); ok {
			return text
		}
		return title()
	}
	button.Content = func(color func() s.Color) {
		ui.DynamicOn(func() float64 {
			if percent, _, ok := read(); ok {
				return percent
			}
			return -1
		}, func(percent float64) {
			if percent < 0 {
				icons.Icon(iconName).Style(s.Width(16), s.Height(16), s.TextColor(color))
				return
			}
			tone := func() s.Color { return meter.Tone(app.Palette.Get(), percent, color()) }
			ui.Box().Style(s.Width(16), s.Height(16), s.TextColor(tone)).Draw(func(painter *ui.Painter, r ui.Rect) {
				meter.DrawRing(painter, r, percent, tone())
			})
		})
	}
}
