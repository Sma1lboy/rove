package connectors

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func dialogTitle(app *state.App, text string) ui.Element {
	return ui.Text(text).Style(
		s.FontSize(kit.Type(app).Title), s.FontWeight(s.Semibold), s.Wrap(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
	)
}

func dialogActions(app *state.App, children func()) ui.Element {
	return ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Justify(s.End), s.Wrap(true)).Children(children)
}

func connectorDialogs(app *state.App, m *model) {
	machineAddDialog(app, m)
	machineHostKeyDialog(app, m)
	machineRenameDialog(app, m)
	machineRemoveDialog(app, m)
	inboxNewDialog(app, m)
	inboxBindDialog(app, m)
	inboxEditDialog(app, m)
	inboxHookTurnOnDialog(app, m)
	ui.Dialog(m.InboxSecretOpen, func(panel ui.Element) {
		created := m.InboxSecret.Peek()
		if created == nil {
			return
		}
		panel.Label(func() string {
			if cur := m.InboxSecret.Get(); cur != nil {
				return fill("connectors.inboxCreatedTitle", "name", cur.Name)
			}
			return i18n.T("connectors.inboxTitle")
		}).Style(kit.Panel(app, 560))
		inboxSecretPanel(app, m, created)
	})
	ui.Dialog(m.InboxHookMadeOpen, func(panel ui.Element) {
		made := m.InboxHookMade.Peek()
		if made == nil {
			return
		}
		panel.Label(func() string {
			if cur := m.InboxHookMade.Get(); cur != nil {
				return fill("connectors.hookMadeTitle", "name", cur.Name)
			}
			return i18n.T("connectors.hookTitle")
		}).Style(kit.Panel(app, 560))
		inboxHookPanel(app, m, made)
	})
}

func machineAddDialog(app *state.App, m *model) {
	ui.Dialog(m.MachineAddOpen, func(panel ui.Element) {
		panel.Label(func() string { return i18n.T("connectors.machinesAdd") }).Style(kit.Panel(app, 480))
		dialogTitle(app, i18n.T("connectors.machinesAdd"))
		noteText(app, i18n.T("connectors.machinesAddressHint"))
		input := ui.TextInput(m.MachineAddTarget)
		input.Placeholder(func() string { return "me@studio.local" })
		input.Label(func() string { return i18n.T("connectors.machinesAddress") })
		input.Key("machine-add-target")
		input.ReadOnly(func() bool { return m.MachineAddBusy.Get() })
		input.OnSubmit(func() { m.machineAdd() })
		input.Style(s.Of(textInputStyle(app), s.Width(s.Fill)))
		ui.Show(func() bool { return m.MachineAddError.Get() != "" }, func() {
			errorLine(app, m.MachineAddError.Get())
		}, func() {})
		dialogActions(app, func() {
			kit.Button(app, kit.ButtonProps{Key: "machine-add-cancel", Label: func() string { return i18n.T("connectors.cancel") }, Disabled: func() bool { return m.MachineAddBusy.Get() }, OnClick: m.machineAddClose})
			kit.Button(app, kit.ButtonProps{Key: "machine-add-submit", Label: func() string { return i18n.T("connectors.machinesConnect") }, Tone: kit.Primary, Disabled: func() bool {
				return m.MachineAddBusy.Get() || strings.TrimSpace(m.MachineAddTarget.Get()) == ""
			}, OnClick: m.machineAdd})
		})
	})
}

func machineHostKeyDialog(app *state.App, m *model) {
	ui.Dialog(m.MachineHostKeyOpen, func(panel ui.Element) {
		step := m.MachineHostKey.Peek()
		if step == nil {
			return
		}
		target := step.Target
		if target == "" {
			target = m.MachineAddTarget.Peek()
		}
		panel.Label(func() string { return i18n.T("connectors.machinesAdd") }).Style(kit.Panel(app, 500))
		dialogTitle(app, i18n.T("connectors.machinesAdd"))
		bodyText(app, fill("connectors.machinesHostKey", "machine", target))
		if len(step.Fingerprints) > 0 {
			monoText(app, strings.Join(step.Fingerprints, "\n"))
		}
		noteText(app, i18n.T("connectors.machinesHostKeyHow"))
		ui.Show(func() bool { return m.MachineAddError.Get() != "" }, func() {
			errorLine(app, m.MachineAddError.Get())
		}, func() {})
		dialogActions(app, func() {
			kit.Button(app, kit.ButtonProps{Key: "machine-hostkey-cancel", Label: func() string { return i18n.T("connectors.cancel") }, Disabled: func() bool { return m.MachineAddBusy.Get() }, OnClick: m.machineHostKeyClose})
			kit.Button(app, kit.ButtonProps{Key: "machine-hostkey-trust", Label: func() string { return i18n.T("connectors.machinesTrust") }, Tone: kit.Primary, Disabled: func() bool { return m.MachineAddBusy.Get() }, OnClick: m.machineTrust})
		})
	})
}

func machineRenameDialog(app *state.App, m *model) {
	ui.Dialog(m.MachineRenameOpen, func(panel ui.Element) {
		panel.Label(func() string { return i18n.T("connectors.machinesRename") }).Style(kit.Panel(app, 440))
		dialogTitle(app, i18n.T("connectors.machinesRename"))
		input := ui.TextInput(m.MachineRenameName)
		input.Placeholder(func() string { return i18n.T("connectors.machinesName") })
		input.Label(func() string { return i18n.T("connectors.machinesName") })
		input.Key("machine-rename-input")
		input.ReadOnly(func() bool { return m.MachineRenameBusy.Get() })
		input.OnSubmit(func() { m.machineRenameSave() })
		input.Style(s.Of(textInputStyle(app), s.Width(s.Fill)))
		input.Focus()
		ui.Show(func() bool { return m.MachineRenameError.Get() != "" }, func() {
			errorLine(app, m.MachineRenameError.Get())
		}, func() {})
		dialogActions(app, func() {
			kit.Button(app, kit.ButtonProps{Key: "machine-rename-cancel", Label: func() string { return i18n.T("connectors.cancel") }, Disabled: func() bool { return m.MachineRenameBusy.Get() }, OnClick: m.machineRenameClose})
			kit.Button(app, kit.ButtonProps{Key: "machine-rename-save", Label: func() string { return i18n.T("connectors.machinesSave") }, Tone: kit.Primary, Disabled: func() bool {
				return m.MachineRenameBusy.Get() || strings.TrimSpace(m.MachineRenameName.Get()) == ""
			}, OnClick: m.machineRenameSave})
		})
	})
}

func machineRemoveDialog(app *state.App, m *model) {
	ui.Dialog(m.MachineRemoveOpen, func(panel ui.Element) {
		panel.Label(func() string {
			return fill("connectors.machinesRemoveTitle", "machine", m.MachineRemoveName.Get())
		}).Style(kit.Panel(app, 460))
		ui.Text(func() string {
			return fill("connectors.machinesRemoveTitle", "machine", m.MachineRemoveName.Get())
		}).Style(
			s.FontSize(kit.Type(app).Title), s.FontWeight(s.Semibold), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		bodyText(app, fill("connectors.machinesRemoveBody", "machine", m.MachineRemoveName.Get()))
		ui.Show(func() bool { return m.MachineRemoveError.Get() != "" }, func() {
			errorLine(app, m.MachineRemoveError.Get())
		}, func() {})
		dialogActions(app, func() {
			kit.Button(app, kit.ButtonProps{Key: "machine-remove-cancel", Label: func() string { return i18n.T("connectors.cancel") }, Disabled: func() bool { return m.MachineRemoveBusy.Get() }, OnClick: m.machineRemoveClose})
			kit.Button(app, kit.ButtonProps{Key: "machine-remove-confirm", Label: func() string { return i18n.T("connectors.machinesRemoveYes") }, Tone: kit.DangerQuiet, Disabled: func() bool { return m.MachineRemoveBusy.Get() }, OnClick: m.machineRemoveSave})
		})
	})
}

func inboxNewDialog(app *state.App, m *model) {
	ui.Dialog(m.InboxNewOpen, func(panel ui.Element) {
		panel.Label(func() string { return i18n.T("connectors.inboxNew") }).Style(kit.Panel(app, 560))
		dialogTitle(app, i18n.T("connectors.inboxNew"))
		input := ui.TextInput(m.InboxNewName)
		input.Label(func() string { return i18n.T("connectors.inboxName") })
		input.Placeholder(func() string { return "Grok Bot" })
		input.Key("inbox-new-name")
		input.ReadOnly(func() bool { return m.InboxNewBusy.Get() })
		input.OnSubmit(func() { m.inboxCreate() })
		input.Style(s.Of(textInputStyle(app), s.Width(s.Fill)))
		input.Focus()
		noteText(app, i18n.T("connectors.inboxIcon"))
		ui.Dynamic(func() {
			selected := m.InboxNewIcon.Get()
			ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
				for _, id := range []string{"inbox", "bell", "alert-triangle", "chart", "hammer", "git-pull-request", "robot", "mail"} {
					iconID := id
					choiceButton(app, "inbox-new-icon:"+iconID, i18n.T("connectors.inboxIcons."+iconID),
						selected == iconID, m.InboxNewBusy.Get(), func() {
							m.InboxNewIcon.Set(iconID)
						})
				}
			})
		})
		ui.Dynamic(func() {
			hook := m.InboxNewHook.Get()
			if hook != "json" && hook != "github" {
				hook = ""
			}
			ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
				ui.Text(i18n.T("connectors.hookReceives")).Style(
					s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
					for _, mode := range []string{"", "json", "github"} {
						modeID := mode
						labelKey := "connectors.hookMode.token"
						if modeID != "" {
							labelKey = "connectors.hookMode." + modeID
						}
						choiceButton(app, "inbox-new-hook:"+modeID, i18n.T(labelKey), hook == modeID,
							m.InboxNewBusy.Get(), func() {
								m.InboxNewHook.Set(modeID)
								if modeID != "" && m.InboxNewDest.Get() == "agent" {
									m.InboxNewDest.Set("")
								}
							})
					}
				})
				noteKey := "connectors.hookModeNote.token"
				if hook != "" {
					noteKey = "connectors.hookModeNote." + hook
				}
				noteText(app, i18n.T(noteKey))
			})
		})
		ui.Text(i18n.T("connectors.inboxPickRoutine")).Style(
			s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		destOptions := func() []string {
			hook := m.InboxNewHook.Get()
			ids := []string{""}
			if hook != "json" && hook != "github" {
				ids = append(ids, "agent")
			}
			for _, bot := range m.inboxBots() {
				ids = append(ids, "bot:"+bot.ID)
			}
			for _, routine := range m.InboxNewRoutines.Get() {
				ids = append(ids, "routine:"+routine.ID)
			}
			cur := m.InboxNewDest.Get()
			found := false
			for _, id := range ids {
				if id == cur {
					found = true
					break
				}
			}
			if !found && cur != "" {
				ids = append(ids, cur)
			}
			return ids
		}
		destLabel := func(value string) string {
			switch {
			case value == "":
				return i18n.T("connectors.inboxDeliverOnly")
			case value == "agent":
				return i18n.T("connectors.inboxStartsAgent")
			case strings.HasPrefix(value, "bot:"):
				id := strings.TrimPrefix(value, "bot:")
				for _, bot := range m.inboxBots() {
					if bot.ID == id {
						return fill("connectors.inboxStartsBot", "name", bot.Name)
					}
				}
				return value
			case strings.HasPrefix(value, "routine:"):
				id := strings.TrimPrefix(value, "routine:")
				for _, routine := range m.InboxNewRoutines.Get() {
					if routine.ID == id {
						return fill("connectors.inboxStartsRoutine", "name", routine.Name)
					}
				}
				return value
			}
			return value
		}
		dest := ui.SelectNamed[func() []string](m.InboxNewDest, destOptions, destLabel)
		dest.Key("inbox-new-dest").Label(func() string { return i18n.T("connectors.inboxPickRoutine") }).Style(s.Of(selectStyle(app), s.Width(s.Fill)))
		dest.Disabled(func() bool { return m.InboxNewBusy.Get() })
		ui.Show(func() bool {
			return strings.HasPrefix(m.InboxNewDest.Get(), "bot:")
		}, func() {
			riskKey := "connectors.inboxBindRisk"
			if hook := m.InboxNewHook.Get(); hook == "json" || hook == "github" {
				riskKey = "connectors.hookBindRisk"
			}
			warningLine(app, i18n.T(riskKey))
		}, func() {})
		ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.End), s.Wrap(true)).Children(func() {
			ui.Column().Style(s.Gap(4)).Children(func() {
				ui.Text(i18n.T("connectors.inboxRate")).Style(
					s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				rate := ui.SelectNamed(m.InboxNewRate, []string{"1/m", "10/m", "1/s", "2/s", "5/s"}, nil)
				rate.Key("inbox-new-rate").Label(func() string { return i18n.T("connectors.inboxRate") }).Style(selectStyle(app))
				rate.Disabled(func() bool { return m.InboxNewBusy.Get() })
			})
			ui.Column().Style(s.Gap(4)).Children(func() {
				ui.Text(i18n.T("connectors.inboxBurst")).Style(
					s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				burst := ui.TextInput(m.InboxNewBurst)
				burst.Label(func() string { return i18n.T("connectors.inboxBurst") })
				burst.Key("inbox-new-burst")
				burst.ReadOnly(func() bool { return m.InboxNewBusy.Get() })
				burst.Style(s.Of(textInputStyle(app), s.Width(90)))
			})
			ui.Column().Style(s.Gap(4)).Children(func() {
				ui.Text(i18n.T("connectors.inboxExpiry")).Style(
					s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				expiry := ui.SelectNamed(m.InboxNewExpiry, []string{"", "7d", "30d", "90d"}, func(value string) string {
					if value == "" {
						return i18n.T("connectors.inboxExpiryNever")
					}
					return fill("connectors.inboxExpiryDays", "days", strings.TrimSuffix(value, "d"))
				})
				expiry.Key("inbox-new-expiry").Label(func() string { return i18n.T("connectors.inboxExpiry") }).Style(selectStyle(app))
				expiry.Disabled(func() bool { return m.InboxNewBusy.Get() })
			})
		})
		ui.Show(func() bool { return m.InboxNewError.Get() != "" }, func() {
			errorLine(app, m.InboxNewError.Get())
		}, func() {})
		dialogActions(app, func() {
			kit.Button(app, kit.ButtonProps{Key: "inbox-new-cancel", Label: func() string { return i18n.T("connectors.cancel") }, Disabled: func() bool { return m.InboxNewBusy.Get() }, OnClick: m.inboxNewClose})
			kit.Button(app, kit.ButtonProps{Key: "inbox-create", Label: func() string { return i18n.T("connectors.inboxCreate") }, Tone: kit.Primary, Disabled: func() bool {
				return m.InboxNewBusy.Get() || strings.TrimSpace(m.InboxNewName.Get()) == ""
			}, OnClick: m.inboxCreate})
		})
	})
}

func inboxBindDialog(app *state.App, m *model) {
	ui.Dialog(m.InboxBindOpen, func(panel ui.Element) {
		panel.Label(func() string {
			return fill("connectors.inboxBindTitle", "name", m.InboxBindName.Get())
		}).Style(kit.Panel(app, 480))
		ui.Text(func() string {
			return fill("connectors.inboxBindTitle", "name", m.InboxBindName.Get())
		}).Style(
			s.FontSize(kit.Type(app).Title), s.FontWeight(s.Semibold), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Text(i18n.T("connectors.inboxGoesTo")).Style(
			s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		options := func() []string {
			ids := []string{""}
			for _, bot := range m.inboxBots() {
				ids = append(ids, bot.ID)
			}
			pick := m.InboxBindPick.Get()
			found := false
			for _, id := range ids {
				if id == pick {
					found = true
					break
				}
			}
			if !found && pick != "" {
				ids = append(ids, pick)
			}
			return ids
		}
		labelOf := func(value string) string {
			if value == "" {
				return i18n.T("connectors.inboxDeliverOnly")
			}
			for _, bot := range m.inboxBots() {
				if bot.ID == value {
					return fill("connectors.inboxStartsBot", "name", bot.Name)
				}
			}
			return value
		}
		sel := ui.SelectNamed[func() []string](m.InboxBindPick, options, labelOf)
		sel.Key("inbox-bind-pick").Label(func() string { return i18n.T("connectors.inboxGoesTo") }).Style(s.Of(selectStyle(app), s.Width(s.Fill)))
		sel.Disabled(func() bool { return m.InboxBindBusy.Get() })
		warningLine(app, i18n.T("connectors.inboxBindRisk")+" "+i18n.T("connectors.inboxBindLater"))
		ui.Show(func() bool { return m.InboxBindError.Get() != "" }, func() {
			errorLine(app, m.InboxBindError.Get())
		}, func() {})
		dialogActions(app, func() {
			kit.Button(app, kit.ButtonProps{Key: "inbox-bind-cancel", Label: func() string { return i18n.T("connectors.cancel") }, Disabled: func() bool { return m.InboxBindBusy.Get() }, OnClick: m.inboxBindClose})
			kit.Button(app, kit.ButtonProps{Key: "inbox-bind-save", Label: func() string { return i18n.T("connectors.inboxBindSave") }, Tone: kit.Primary, Disabled: func() bool { return m.InboxBindBusy.Get() }, OnClick: m.inboxBindSave})
		})
	})
}

func inboxEditDialog(app *state.App, m *model) {
	ui.Dialog(m.InboxEditOpen, func(panel ui.Element) {
		panel.Label(func() string {
			return fill("connectors.inboxEdit", "name", m.InboxEditName.Get())
		}).Style(kit.Panel(app, 500))
		ui.Text(func() string {
			return fill("connectors.inboxEdit", "name", m.InboxEditName.Get())
		}).Style(
			s.FontSize(kit.Type(app).Title), s.FontWeight(s.Semibold), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		input := ui.TextInput(m.InboxEditName)
		input.Label(func() string { return i18n.T("connectors.inboxName") })
		input.Key("inbox-edit-name")
		input.ReadOnly(func() bool { return m.InboxEditBusy.Get() })
		input.OnSubmit(func() { m.inboxEditSave() })
		input.Style(s.Of(textInputStyle(app), s.Width(s.Fill)))
		noteText(app, i18n.T("connectors.inboxIcon"))
		ui.Dynamic(func() {
			selected := m.InboxEditIcon.Get()
			ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
				for _, id := range []string{"inbox", "bell", "alert-triangle", "chart", "hammer", "git-pull-request", "robot", "mail"} {
					iconID := id
					choiceButton(app, "inbox-edit-icon:"+iconID, i18n.T("connectors.inboxIcons."+iconID),
						selected == iconID, m.InboxEditBusy.Get(), func() {
							m.InboxEditIcon.Set(iconID)
						})
				}
			})
		})
		ui.Show(func() bool { return m.InboxEditError.Get() != "" }, func() {
			errorLine(app, m.InboxEditError.Get())
		}, func() {})
		dialogActions(app, func() {
			kit.Button(app, kit.ButtonProps{Key: "inbox-edit-cancel", Label: func() string { return i18n.T("connectors.cancel") }, Disabled: func() bool { return m.InboxEditBusy.Get() }, OnClick: m.inboxEditClose})
			kit.Button(app, kit.ButtonProps{Key: "inbox-edit-save", Label: func() string { return i18n.T("connectors.save") }, Tone: kit.Primary, Disabled: func() bool {
				return m.InboxEditBusy.Get() || strings.TrimSpace(m.InboxEditName.Get()) == ""
			}, OnClick: m.inboxEditSave})
		})
	})
}

func inboxHookTurnOnDialog(app *state.App, m *model) {
	ui.Dialog(m.InboxHookOpen, func(panel ui.Element) {
		panel.Label(func() string {
			return fill("connectors.hookOnTitle", "name", m.InboxHookName.Get())
		}).Style(kit.Panel(app, 500))
		ui.Text(func() string {
			return fill("connectors.hookOnTitle", "name", m.InboxHookName.Get())
		}).Style(
			s.FontSize(kit.Type(app).Title), s.FontWeight(s.Semibold), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
			ui.Text(i18n.T("connectors.hookReceives")).Style(
				s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			ui.Dynamic(func() {
				mode := m.InboxHookMode.Get()
				ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
					choiceButton(app, "inbox-hook-mode:json", i18n.T("connectors.hookMode.json"), mode == "json",
						m.InboxHookBusy.Get(), func() { m.InboxHookMode.Set("json") })
					choiceButton(app, "inbox-hook-mode:github", i18n.T("connectors.hookMode.github"), mode == "github",
						m.InboxHookBusy.Get(), func() { m.InboxHookMode.Set("github") })
				})
			})
			ui.Text(func() string {
				mode := m.InboxHookMode.Get()
				if mode != "json" && mode != "github" {
					mode = "github"
				}
				return i18n.T("connectors.hookModeNote." + mode)
			}).Style(
				s.FontSize(kit.Type(app).Meta), s.LineHeight(1.4), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
		ui.Show(func() bool { return m.InboxHookAgentOnly.Get() }, func() {
			warningLine(app, i18n.T("connectors.hookNeverAgent"))
		}, func() {})
		ui.Show(func() bool { return m.InboxHookError.Get() != "" }, func() {
			errorLine(app, m.InboxHookError.Get())
		}, func() {})
		dialogActions(app, func() {
			kit.Button(app, kit.ButtonProps{Key: "inbox-hook-cancel", Label: func() string { return i18n.T("connectors.cancel") }, Disabled: func() bool { return m.InboxHookBusy.Get() }, OnClick: m.inboxHookClose})
			kit.Button(app, kit.ButtonProps{Key: "inbox-hook-confirm", Label: func() string { return i18n.T("connectors.hookOn") }, Tone: kit.Primary, Disabled: func() bool { return m.InboxHookBusy.Get() }, OnClick: func() {
				mode := m.InboxHookMode.Peek()
				if mode != "json" && mode != "github" {
					mode = "github"
				}
				m.inboxHook(m.InboxHookID.Peek(), "on", mode)
			}})
		})
	})
}
