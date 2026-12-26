package mods

import (
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	shared "rove-native/internal/mods"
	"rove-native/internal/state"
)

func sectionLabel(app *state.App, text string) {
	ui.Text(text).Style(
		s.FontSize(typeScale(app).Meta), s.FontWeight(s.Medium), s.Padding(4, 2),
		s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
	)
}

func installedTab(app *state.App, m *Model, reg *feature.Registry) {
	plugins := m.Plugins.Peek()
	builtins := m.Builtins.Peek()
	busy := m.busy()
	if plugins.Err != "" {
		ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
			errorLine(app, tf("mods.error", "message", plugins.Err))
			secondaryButton(app, "mods-plugins-retry", func() string { return i18n.T("mods.retry") }, nil, m.loadPlugins)
		})
	}
	if !plugins.Loaded && plugins.Err == "" {
		noteText(app, i18n.T("mods.loading"))
	}
	if plugins.Loaded {
		if len(plugins.Rows) == 0 {
			noteText(app, i18n.T("mods.none"))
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
			errorLine(app, tf("mods.error", "message", builtins.Err))
			secondaryButton(app, "mods-builtins-retry", func() string { return i18n.T("mods.retry") }, nil, m.loadBuiltins)
		})
	}
	if !builtins.Loaded && builtins.Err == "" {
		noteText(app, i18n.T("mods.loading"))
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
					noteText(app, i18n.T("mods.flow.try"))
				})
				secondaryButton(app, "mods-installed-flow-preview", func() string { return i18n.T("mods.preview") }, nil, func() {
					m.showFeature("flow")
				})
			})
		})
	}
	installFromGithub(app, m, busy)
}

func modMeta(row shared.Row) string {
	parts := make([]string, 0, 5)
	if row.Version != "" {
		parts = append(parts, tf("mods.version", "version", row.Version))
	}
	if row.Linked {
		parts = append(parts, i18n.T("mods.linked"))
	}
	if !row.PlatformOK {
		parts = append(parts, i18n.T("mods.platformBad"))
	}
	if row.Declares != nil && row.Declares.Widgets > 0 {
		parts = append(parts, tf("mods.widgets", "count", strconv.Itoa(row.Declares.Widgets)))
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
	enabled := row.Enabled
	ui.Column().Style(
		s.Width(300), s.Padding(14), s.Gap(10), s.Radius(12),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Key("mods-card:" + row.ID).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Start)).Children(func() {
			modMark(app, name, row.Icon, "")
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
				ui.Text(name).Style(
					s.FontSize(typeScale(app).Body), s.FontWeight(s.Medium), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				meta := modMeta(row)
				if meta != "" {
					subtleText(app, meta)
				}
			})
		})
		noteText(app, modAbout(row))
		if row.UpdateAvailable {
			ui.Row().Style(s.Wrap(true), s.Gap(6), s.Align(s.Center)).Children(func() {
				statePill(app, i18n.T("mods.updateAvailable"), "warning")
				warningLine(app, i18n.T("mods.updateHint"))
			})
		}
		ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			pillText := i18n.T("mods.off")
			tone := "muted"
			if enabled {
				pillText = i18n.T("mods.on")
				tone = "success"
			}
			statePill(app, pillText, tone)
			if m.busyName() == "enable:"+row.ID || m.busyName() == "remove:"+row.ID {
				noteText(app, i18n.T("mods.refreshing"))
			}
			disabled := func() bool { return busy }
			if enabled {
				secondaryButton(app, "mods-toggle:"+row.ID, func() string { return i18n.T("mods.turnOff") }, disabled, func() {
					m.setEnabled(row, false)
				})
			} else {
				primaryButton(app, "mods-toggle:"+row.ID, func() string { return i18n.T("mods.enable") }, disabled, func() {
					m.setEnabled(row, true)
				})
			}
			linkButton(app, "mods-remove:"+row.ID, func() string { return i18n.T("mods.remove") }, disabled, func() {
				m.requestRemove(row)
			})
		})
		if m.RemoveOpen.Get() && m.RemoveID.Get() == row.ID {
			title, body, action := shared.RemoveCopy(name, row.Linked)
			confirmBlock(app, "mods-remove-confirm:"+row.ID, title, body, action, busy, func() {
				m.remove(row)
			}, m.cancelRemove)
		}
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
	_, kanbanPage := reg.Page("kanban")
	ui.Column().Style(
		s.Width(300), s.Padding(14), s.Gap(10), s.Radius(12),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Key("mods-builtin-card:" + row.ID).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Start)).Children(func() {
			modMark(app, row.Name, "", builtinGlyph(row.ID))
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
				ui.Text(row.Name).Style(
					s.FontSize(typeScale(app).Body), s.FontWeight(s.Medium), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				subtleText(app, i18n.T("mods.builtin"))
			})
		})
		noteText(app, row.Description)
		ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			pillText := i18n.T("mods.off")
			tone := "muted"
			if row.Installed {
				pillText = i18n.T("mods.on")
				tone = "success"
			}
			statePill(app, pillText, tone)
			disabled := func() bool { return busy }
			if row.Installed {
				if row.ID == "kanban" && kanbanPage {
					primaryButton(app, "mods-builtin-open:"+row.ID, func() string { return i18n.T("mods.open") }, nil, func() {
						app.Page.Set("kanban")
					})
				}
				secondaryButton(app, "mods-builtin-toggle:"+row.ID, func() string { return i18n.T("mods.turnOff") }, disabled, func() {
					m.setBuiltin(row, false)
				})
			} else {
				primaryButton(app, "mods-builtin-toggle:"+row.ID, func() string { return i18n.T("mods.enable") }, disabled, func() {
					m.setBuiltin(row, true)
				})
			}
		})
	})
}

func installFromGithub(app *state.App, m *Model, busy bool) {
	ui.Column().Style(panelStyle(app)).Children(func() {
		ui.Column().Style(s.Gap(2)).Children(func() {
			nameText(app, i18n.T("mods.installLabel"))
			noteText(app, i18n.T("mods.installLine"))
		})
		ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			input := ui.TextInput(m.InstallSpec)
			input.Placeholder(func() string { return i18n.T("mods.installPlaceholder") })
			input.Label(func() string { return i18n.T("mods.installLabel") })
			input.Key("mods-install-spec")
			input.OnSubmit(func() {
				m.validateAndOpenInstall()
			})
			input.Style(s.Of(textInputStyle(app), s.Grow(1), s.MinWidth(220)))
			disabled := func() bool {
				return busy || !shared.ValidSpec(strings.TrimSpace(m.InstallSpec.Get()))
			}
			label := func() string {
				if strings.HasPrefix(m.busyName(), "install:") {
					return i18n.T("mods.installing")
				}
				return i18n.T("mods.install")
			}
			primaryButton(app, "mods-install-button", label, disabled, m.validateAndOpenInstall)
		})
		noteText(app, i18n.T("mods.installHint"))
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
