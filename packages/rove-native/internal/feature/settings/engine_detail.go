package settings

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func (es *engineState) editing(kind, id string) bool {
	return es.editOpen.Get() && es.editKind.Get() == kind && es.editID.Get() == id
}

func inlineEdit(app *state.App, es *engineState, placeholderKey, labelKey string, mono bool) {
	ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
			input := ui.TextInput(es.editText)
			input.Placeholder(tr(placeholderKey))
			input.Label(tr(labelKey))
			input.OnSubmit(es.saveEdit)
			input.OnKey(func(k ui.KeyEvent) bool {
				if k.Key == ui.KeyEscape && k.Mods == 0 {
					es.editOpen.Set(false)
					return true
				}
				return false
			})
			input.Key("engine-edit-input").AutoFocus()
			input.Style(s.Of(kit.Input(app), s.Grow(1), s.MinWidth(0), s.Width(0)))
			if mono {
				input.Style(s.Font(theme.MonoFont))
			}
			kit.Button(app, kit.ButtonProps{Key: "engine-edit-save", Label: tr("settings.engines.save"), Tone: kit.Primary, OnClick: es.saveEdit})
			kit.Button(app, kit.ButtonProps{Key: "engine-edit-cancel", Label: tr("settings.engines.cancel"), OnClick: func() { es.editOpen.Set(false) }})
		})
		ui.Show(func() bool { return es.editErr.Get() != "" }, func() {
			ui.Text(es.editErr.Get).Style(
				s.FontSize(kit.Type(app).Meta), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Error }),
			)
		}, func() {})
	})
}

func factRow(app *state.App, labelKey string, body func()) {
	ui.Box().Style(s.Width(s.Fill), s.Height(1), s.Background(func() s.Color { return app.Palette.Get().LineFaint }))
	ui.Row().Style(s.Width(s.Fill), s.MinHeight(36), s.Align(s.Center), s.Gap(12), s.Padding(6, 0)).Children(func() {
		ui.Text(tr(labelKey)).Style(
			s.FontSize(kit.Type(app).Meta), s.Width(96), s.Shrink(0),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		ui.Row().Style(s.Grow(1), s.MinWidth(0), s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(body)
	})
}

func factText(app *state.App, value string, mono bool) {
	el := ui.Text(value).Style(
		s.FontSize(kit.Type(app).Meta), s.MinWidth(0), s.Wrap(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
	)
	if mono {
		el.Style(s.Font(theme.MonoFont))
	}
}

func textFact(app *state.App, labelKey string, value func() string) {
	factRow(app, labelKey, func() {
		ui.Text(value).Style(
			s.FontSize(kit.Type(app).Meta), s.Grow(1), s.MinWidth(0), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	})
}

func hooksSentence(e engineInfo) string {
	if e.ConfigIssue != "" {
		return tf("settings.engines.hooksBlocked", "reason", e.ConfigIssue)
	}
	switch e.Hooks {
	case "outdated":
		return i18n.T("settings.engines.hooksOutdated")
	case "not-installed":
		if e.BinaryFound != nil && !*e.BinaryFound {
			return i18n.T("settings.engines.hooksAwaitEngine")
		}
		return i18n.T("settings.engines.hooksMissing")
	}
	return i18n.T("settings.engines.hooksUnsupported")
}

func engineDetail(app *state.App, es *engineState, e engineInfo) {
	ui.Column().Style(s.Width(s.Fill), s.Padding(0, 16, 12, 64)).Children(func() {
		factRow(app, "settings.engines.program", func() {
			if e.BinaryFound != nil && *e.BinaryFound {
				path := e.Binary
				if e.BinaryPath != nil && *e.BinaryPath != "" {
					path = *e.BinaryPath
				}
				factText(app, path, true)
				return
			}
			key := "settings.engines.programUnknown"
			if e.BinaryFound != nil {
				key = "settings.engines.programMissing"
			}
			ui.Text(func() string { return tf(key, "binary", e.Binary) }).Style(
				s.FontSize(kit.Type(app).Meta), s.Grow(1), s.MinWidth(0), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
		factRow(app, "settings.engines.command", func() {
			ui.Show(func() bool { return es.editing("command", e.ID) }, func() {
				inlineEdit(app, es, "settings.engines.commandPlaceholder", "settings.engines.command", true)
			}, func() {
				factText(app, e.Command, true)
				kit.Link(app, "engine-edit-command:"+e.ID, tr("settings.engines.commandEdit"), func() {
					es.beginEdit("command", e.ID, e.Name, e.Command)
				})
			})
		})
		textFact(app, "settings.engines.signIn", func() string {
			switch e.Login {
			case "yes":
				return i18n.T("settings.engines.signedIn")
			case "no":
				return i18n.T("settings.engines.signedOut")
			}
			return i18n.T("settings.engines.signInUnknown")
		})
		if e.Hooks != "installed" || e.ConfigIssue != "" {
			textFact(app, "settings.engines.reporting", func() string { return hooksSentence(e) })
		}
		if e.Skill == "outdated" || e.Skill == "not-installed" {
			textFact(app, "settings.engines.skill", func() string {
				if e.Skill == "outdated" {
					return i18n.T("settings.engines.skillOutdated")
				}
				return i18n.T("settings.engines.skillMissing")
			})
		}
		if e.Custom {
			textFact(app, "settings.engines.adapter", func() string {
				if e.Protocol != nil && strings.TrimSpace(*e.Protocol) != "" {
					return tf("settings.engines.adapterDeclared", "protocol", *e.Protocol)
				}
				return i18n.T("settings.engines.adapterGeneric")
			})
		}
		iconFact(app, es, e)
		if e.Profilable {
			profilesFact(app, es, e)
		}
		engineActions(app, es, e)
	})
}

func iconFact(app *state.App, es *engineState, e engineInfo) {
	factRow(app, "settings.engines.iconLabel", func() {
		custom := func() bool { return es.iconSet.Get()[e.ID].Img != nil }
		ui.Show(custom, func() { engineIconView(app, es, e, 20) }, func() {})
		kit.Link(app, "engine-icon:"+e.ID, tr("settings.engines.icon"), func() { es.pickIcon(e.ID) })
		ui.Show(custom, func() {
			kit.Link(app, "engine-icon-reset:"+e.ID, tr("settings.engines.iconReset"), func() { es.saveIcon(e.ID, "") })
		}, func() {})
	})
}

func profilesFact(app *state.App, es *engineState, e engineInfo) {
	factRow(app, "settings.engines.profiles", func() {
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(4), s.Align(s.Start)).Children(func() {
			if len(e.Profiles) == 0 {
				ui.Show(func() bool { return !es.editing("profile", e.ID) }, func() {
					ui.Text(tr("settings.engines.profilesNone")).Style(
						s.FontSize(kit.Type(app).Meta), s.Wrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}, func() {})
			}
			for _, p := range e.Profiles {
				name := p.Name
				ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
					factText(app, name, true)
					kit.IconButton(app, kit.IconButtonProps{Key: "engine-profile-remove:" + e.ID + ":" + name, Icon: "close", Label: func() string { return tf("settings.engines.profileRemove", "name", name) }, OnClick: func() { es.run("engine.profile.remove", map[string]any{"name": name}, nil) }, Size: 24, IconSize: 14})
				})
			}
			ui.Show(func() bool { return es.editing("profile", e.ID) }, func() {
				inlineEdit(app, es, "settings.engines.profileNamePlaceholder", "settings.engines.profileName", true)
			}, func() {
				kit.Link(app, "engine-profile-add:"+e.ID, tr("settings.engines.profileAdd"), func() {
					es.beginEdit("profile", e.ID, e.Name, "")
				})
			})
		})
	})
}

func engineActions(app *state.App, es *engineState, e engineInfo) {
	ui.Show(func() bool { return es.editing("name", e.ID) }, func() {
		inlineEdit(app, es, "settings.engines.namePlaceholder", "settings.engines.rename", false)
	}, func() {
		if !e.Custom && !e.Customized {
			return
		}
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.PaddingTop(8), s.Align(s.Center), s.Justify(s.SpaceBetween)).Children(func() {
			if e.Custom {
				kit.Button(app, kit.ButtonProps{Key: "engine-rename:" + e.ID, Label: tr("settings.engines.rename"), OnClick: func() {
					es.beginEdit("name", e.ID, e.Name, e.Name)
				}})
			} else {
				ui.Box()
			}
			reset := func() { es.run("engine.reset", map[string]any{"id": e.ID}, nil) }
			if e.Custom {
				kit.Link(app, "engine-reset:"+e.ID, tr("settings.engines.remove"), reset, kit.Red)
			} else {
				kit.Link(app, "engine-reset:"+e.ID, tr("settings.engines.reset"), reset)
			}
		})
	})
}
