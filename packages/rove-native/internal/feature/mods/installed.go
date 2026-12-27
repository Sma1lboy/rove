package mods

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	shared "rove-native/internal/modshared"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func installedTab(app *state.App, m *Model) {
	plugins := m.Plugins.Peek()
	builtins := m.Builtins.Peek()
	if !plugins.Loaded {
		kit.Note(app, i18n.T("mods.loading"))
		return
	}
	if plugins.Err != "" {
		failedLine(app, "mods-plugins-retry", plugins.Err, m.loadPlugins)
		if len(plugins.Rows) == 0 {
			return
		}
	} else if len(plugins.Rows) == 0 {
		kit.Note(app, i18n.T("mods.none"))
	}
	if len(plugins.Rows) > 0 {
		group(app, i18n.T("mods.installed"), func() {
			grid(func() {
				for _, row := range plugins.Rows {
					installedCard(app, m, row)
				}
			})
		})
	}
	if len(builtins.Rows) > 0 {
		group(app, i18n.T("mods.builtin"), func() {
			grid(func() {
				for _, row := range builtins.Rows {
					builtinCard(app, m, row)
				}
			})
		})
	}
	if !shared.HasFlow(plugins.Rows) {
		ui.Row().Style(panelAttr(app, 16), s.Width(s.Fill), s.Gap(12), s.Align(s.Center)).Children(func() {
			modMark(app, flowName, "", "brand-github")
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
				nameText(app, flowName)
				kit.Note(app, i18n.T("mods.flow.try"))
			})
			button(app, "mods-installed-flow-preview", func() string { return i18n.T("mods.preview") }, kit.Neutral, nil, func() {
				m.showFeature("flow")
			})
		})
	}
	installFromGithub(app, m)
}

func modMeta(row shared.Row) string {
	var parts []string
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

func modSwitch(m *Model, key, name string, on bool, flip func(bool)) {
	sig := ui.NewSignal(on)
	ui.Watch(sig.Get, func(v, _ bool) {
		if v != on && !m.busy() {
			flip(v)
		}
	})
	ui.Switch(sig, "").Key(key).Label(func() string { return name }).Disabled(func() bool { return m.busy() })
}

func installedCard(app *state.App, m *Model, row shared.Row) {
	name := shared.DisplayName(row)
	modCard(app, modCardProps{
		Key: "mods-card:" + row.ID, Name: name, Meta: modMeta(row), Desc: modAbout(row), Icon: row.Icon,
		Action: func() {
			kit.MoreMenu(app, "mods-more:"+row.ID, func() string { return tf("mods.more", "name", name) }, func() []kit.MenuAction {
				var actions []kit.MenuAction
				if row.Enabled && row.Declares != nil && row.Declares.Widgets > 0 {
					actions = append(actions, kit.MenuAction{Label: i18n.T("mods.widgetsDialog"), Run: func() { m.openWidgets(row.ID) }})
				}
				return append(actions, kit.MenuAction{Label: i18n.T("mods.remove"), Danger: true, Disabled: m.busy(), Run: func() { m.requestRemove(row) }})
			})
			modSwitch(m, "mods-switch:"+row.ID, name, row.Enabled, func(v bool) { m.setEnabled(row, v) })
		},
	})
}

func builtinGlyph(id string) string {
	switch id {
	case "kanban":
		return "layout-kanban"
	case "issues":
		return "circle-dot"
	}
	return ""
}

func builtinCard(app *state.App, m *Model, row shared.Builtin) {
	modCard(app, modCardProps{
		Key: "mods-builtin-card:" + row.ID, Name: row.Name, Meta: i18n.T("mods.builtin"), Desc: row.Description, Glyph: builtinGlyph(row.ID),
		Action: func() {
			modSwitch(m, "mods-builtin-switch:"+row.ID, row.Name, row.Installed, func(v bool) { m.setBuiltin(row, v) })
		},
	})
}

func installFromGithub(app *state.App, m *Model) {
	ui.Column().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Start)).Children(func() {
		kit.Link(app, "mods-install-toggle", func() string { return i18n.T("mods.installLabel") }, func() {
			m.InstallFormOpen.Set(!m.InstallFormOpen.Peek())
		})
		if !m.InstallFormOpen.Get() {
			return
		}
		ui.Column().Style(s.Width(s.Fill), s.MaxWidth(448), s.Gap(8)).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
				input := ui.TextInput(m.InstallSpec)
				input.Placeholder(func() string { return "owner/repo" })
				input.Label(func() string { return i18n.T("mods.installLabel") })
				input.Key("mods-install-spec")
				input.OnSubmit(m.askInstall)
				input.Style(s.Of(kit.Input(app), s.Grow(1), s.MinWidth(0), s.Font(theme.MonoFont)))
				button(app, "mods-install-button", func() string { return i18n.T("mods.install") }, kit.Neutral,
					func() bool { return strings.TrimSpace(m.InstallSpec.Get()) == "" }, m.askInstall)
			})
			clamped(app, i18n.T("mods.installHint"))
		})
	})
}
