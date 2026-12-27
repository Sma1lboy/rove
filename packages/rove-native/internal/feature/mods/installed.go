package mods

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	shared "rove-native/internal/modshared"
	"rove-native/internal/state"
)

func sectionLabel(app *state.App, text string) {
	ui.Text(text).Style(
		s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium), s.Padding(4, 2),
		s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
	)
}

func installedTab(app *state.App, m *Model, reg *feature.Registry) {
	plugins := m.Plugins.Peek()
	builtins := m.Builtins.Peek()
	busy := m.busy()
	if plugins.Err != "" {
		ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
			kit.ErrorLine(app, tf("mods.error", "message", plugins.Err))
			button(app, "mods-plugins-retry", func() string { return i18n.T("mods.retry") }, kit.Neutral, nil, m.loadPlugins)
		})
	}
	if !plugins.Loaded && plugins.Err == "" {
		kit.Note(app, i18n.T("mods.loading"))
	}
	if plugins.Loaded {
		if len(plugins.Rows) == 0 {
			kit.Note(app, i18n.T("mods.none"))
		} else {
			sectionLabel(app, i18n.T("mods.installed"))
			ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(12), s.Align(s.Start)).Children(func() {
				for _, row := range plugins.Rows {
					p := row
					installedCard(app, m, p, busy)
				}
			})
		}
	}
	if builtins.Err != "" {
		ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
			kit.ErrorLine(app, tf("mods.error", "message", builtins.Err))
			button(app, "mods-builtins-retry", func() string { return i18n.T("mods.retry") }, kit.Neutral, nil, m.loadBuiltins)
		})
	}
	if !builtins.Loaded && builtins.Err == "" {
		kit.Note(app, i18n.T("mods.loading"))
	}
	if builtins.Loaded && len(builtins.Rows) > 0 {
		sectionLabel(app, i18n.T("mods.builtin"))
		ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(12), s.Align(s.Start)).Children(func() {
			for _, row := range builtins.Rows {
				b := row
				builtinCard(app, m, reg, b, busy)
			}
		})
	}
	if plugins.Loaded && !shared.HasFlow(plugins.Rows) {
		card(app, func() {
			ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Center)).Children(func() {
				modMark(app, i18n.T("mods.flow.name"), "", "brand-github")
				ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
					titleText(app, i18n.T("mods.flow.name"))
					kit.Note(app, i18n.T("mods.flow.try"))
				})
				button(app, "mods-installed-flow-preview", func() string { return i18n.T("mods.preview") }, kit.Neutral, nil, func() {
					m.showFeature("flow")
				})
			})
		})
	}
	installFromGithub(app, m, busy)
}

func modMeta(row shared.Row) string {
	parts := make([]string, 0, 4)
	if row.Version != "" {
		parts = append(parts, "v"+row.Version)
	}
	if row.Linked {
		parts = append(parts, i18n.T("mods.linked"))
	}
	if !row.PlatformOK {
		parts = append(parts, i18n.T("mods.platformBad"))
	}
	return strings.Join(parts, " · ")
}

func modAbout(row shared.Row) string {
	if row.Declares == nil {
		return i18n.T("mods.unreadable")
	}
	return row.Description
}

func installedCard(app *state.App, m *Model, row shared.Row, busy bool) {
	name := shared.DisplayName(row)
	switchSig := ui.NewSignal(row.Enabled)
	ui.Watch(switchSig.Get, func(v, _ bool) {
		if m.busy() || v == row.Enabled {
			return
		}
		m.setEnabled(row, v)
	})
	ui.Column().Style(
		s.Width(300), s.Padding(14), s.Gap(12), s.Radius(12),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Key("mods-card:" + row.ID).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Start)).Children(func() {
			modMark(app, name, row.Icon, "")
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
				ui.Text(name).Style(
					s.FontSize(kit.Type(app).Body), s.FontWeight(s.Medium), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				meta := modMeta(row)
				if meta != "" {
					kit.Fine(app, meta)
				}
			})
			kit.MoreMenu(app, "mods-more:"+row.ID, func() string {
				return tf("mods.more", "name", name)
			}, func() []kit.MenuAction {
				actions := make([]kit.MenuAction, 0, 2)
				if row.Enabled && row.Declares != nil && row.Declares.Widgets > 0 {
					actions = append(actions, kit.MenuAction{
						Label: i18n.T("mods.widgetsDialog"), Disabled: m.busy(), Run: func() {
							m.openWidgets(row.ID)
						},
					})
				}
				actions = append(actions, kit.MenuAction{
					Label: i18n.T("mods.remove"), Danger: true, Disabled: m.busy(), Run: func() {
						m.requestRemove(row)
					},
				})
				return actions
			})
			ui.Switch(switchSig, "").Key("mods-switch:" + row.ID).
				Label(func() string { return name }).
				Disabled(func() bool { return busy || m.busy() })
		})
		kit.Note(app, modAbout(row))
	})
}

func builtinGlyph(id string) string {
	switch id {
	case "kanban":
		return "layout-kanban"
	case "issues":
		return "circle-dot"
	}
	return "puzzle"
}

func builtinCard(app *state.App, m *Model, reg *feature.Registry, row shared.Builtin, busy bool) {
	_ = reg
	switchSig := ui.NewSignal(row.Installed)
	ui.Watch(switchSig.Get, func(v, _ bool) {
		if m.busy() || v == row.Installed {
			return
		}
		m.setBuiltin(row, v)
	})
	ui.Column().Style(
		s.Width(300), s.Padding(14), s.Gap(12), s.Radius(12),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Key("mods-builtin-card:" + row.ID).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Start)).Children(func() {
			modMark(app, row.Name, "", builtinGlyph(row.ID))
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
				ui.Text(row.Name).Style(
					s.FontSize(kit.Type(app).Body), s.FontWeight(s.Medium), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				kit.Fine(app, i18n.T("mods.builtin"))
			})
			ui.Switch(switchSig, "").Key("mods-builtin-switch:" + row.ID).
				Label(func() string { return row.Name }).
				Disabled(func() bool { return busy || m.busy() })
		})
		kit.Note(app, row.Description)
	})
}

func installFromGithub(app *state.App, m *Model, busy bool) {
	ui.Column().Style(s.Width(s.Fill), s.Gap(10)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Start)).Children(func() {
			kit.Link(app, "mods-install-toggle", func() string { return i18n.T("mods.installLabel") }, func() {
				m.InstallFormOpen.Set(!m.InstallFormOpen.Get())
			})
		})
		if !m.InstallFormOpen.Get() {
			return
		}
		ui.Column().Style(panelStyle(app)).Children(func() {
			ui.Column().Style(s.Gap(2)).Children(func() {
				nameText(app, i18n.T("mods.installLabel"))
				kit.Note(app, i18n.T("mods.installLine"))
			})
			ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
				input := ui.TextInput(m.InstallSpec)
				input.Placeholder(func() string { return i18n.T("mods.installPlaceholder") })
				input.Label(func() string { return i18n.T("mods.installLabel") })
				input.Key("mods-install-spec")
				input.OnSubmit(func() {
					m.validateAndOpenInstall()
				})
				input.Style(s.Of(kit.Input(app), s.Grow(1), s.MinWidth(220)))
				disabled := func() bool {
					return busy || !shared.ValidSpec(strings.TrimSpace(m.InstallSpec.Get()))
				}
				label := func() string {
					if strings.HasPrefix(m.busyName(), "install:") {
						return i18n.T("mods.installing")
					}
					return i18n.T("mods.install")
				}
				button(app, "mods-install-button", label, kit.Primary, disabled, m.validateAndOpenInstall)
			})
			kit.Note(app, i18n.T("mods.installHint"))
		})
	})
}

func (m *Model) validateAndOpenInstall() {
	spec := strings.TrimSpace(m.InstallSpec.Peek())
	if !shared.ValidSpec(spec) {
		m.Err.Set(shared.SpecInvalid())
		return
	}
	m.openInstall(spec)
}
