package newsession

import (
	"fmt"
	"rove-native/internal/feature/composer"
	"rove-native/internal/kit"
	"slices"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

const (
	machineAuto    = "auto"
	machineSandbox = "sandbox:e2b"
)

func machineStateWord(st string) string {
	switch st {
	case "connecting":
		return i18n.T("newsession.stateConnecting")
	case "unsupported":
		return i18n.T("newsession.stateUnsupported")
	case "mismatch":
		return i18n.T("newsession.stateMismatch")
	case "offline":
		return i18n.T("newsession.stateOffline")
	}
	return st
}

func machineLabelText(row machineRow) string {
	name := row.HostLabel
	if name == "" {
		name = row.Alias
	}
	if row.State == "online" {
		if row.Version != "" {
			return name + " · v" + row.Version
		}
		return name
	}
	word := machineStateWord(row.State)
	if row.State == "mismatch" && row.Version != "" {
		return name + " · ⚠ v" + row.Version + " (" + word + ")"
	}
	return name + " · " + word
}

func (ns *session) switchMachine(picked string) {
	primary := ""
	if repos := ns.repoPicked.Peek(); len(repos) > 0 {
		primary = repos[0]
	}
	alias := picked
	auto := picked == machineAuto
	sandbox := picked == machineSandbox
	if auto || sandbox {
		alias = ""
	}
	ns.autoMachine.Set(auto)
	ns.sandbox.Set(sandbox)
	prevMachine := ns.machine.Peek()
	prevPick := ns.remotePick.Peek()
	ns.carryFrom = ""
	ns.carryRef = ""
	if alias != "" {
		if prevMachine != "" {
			ns.carryFrom = prevMachine
			if prevPick.Set {
				ns.carryRef = prevPick.Ref
			}
		} else {
			ns.carryFrom = "local"
			ns.carryRef = primary
		}
	}
	ns.machine.Set(alias)
	ns.remotePick.Set(remotePickState{})
	ns.remoteBase.Set("")
	ns.repoTouched = true
	ns.repoQuery.Set("")
	ns.ungrouped.Set(false)
	ns.clearError()
	ns.save()
	if alias != "" && ns.carryFrom != "" {
		lists := ns.repoLists.Peek()
		fromState, okFrom := lists[ns.carryFrom]
		toState := lists[alias]
		if okFrom && fromState.Loaded && toState.Loaded {
			if repoListProblem(fromState) == "" && repoListProblem(toState) == "" {
				ns.remotePick.Set(carriedPick(ns.carryRef, fromState.Repos, toState.Repos))
			}
			ns.carryFrom = ""
			ns.carryRef = ""
		}
	}
	ns.ensureRemoteMachine(alias)
}

func machineChip(app *state.App, ns *session) {
	open := ui.NewSignal(false)
	active := func() bool { return open.Get() }
	name := func() string {
		if ns.autoMachine.Get() {
			return i18n.T("newsession.machineAuto")
		}
		if ns.sandbox.Get() {
			return i18n.T("newsession.machineE2b")
		}
		if m := ns.machine.Get(); m != "" {
			for _, row := range ns.machines.Get() {
				if row.Alias == m {
					if row.HostLabel != "" {
						return row.HostLabel
					}
					return row.Alias
				}
			}
			return m
		}
		return i18n.T("newsession.thisMachine")
	}
	var anchor ui.Element
	anchor = chipButton(app, "newsession-machine-chip", name, func() string {
		return i18n.T("newsession.machine")
	}, active, menuToggle(open), func() {
		icon("device-desktop").Style(
			s.Width(14), s.Height(14),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Text(name).Style(chipTextStyle(app, active), s.MaxWidth(220))
	})
	ui.PopoverBase(anchor, open, func(panel ui.Element) {
		panel.Style(popoverStyle(app, 320))
		ui.Dynamic(func() {
			machines := ns.machines.Get()
			sandboxes := ns.sandboxes.Get()
			picked := ""
			if ns.autoMachine.Get() {
				picked = machineAuto
			} else if ns.sandbox.Get() {
				picked = machineSandbox
			} else {
				picked = ns.machine.Get()
			}
			ui.Column().Style(s.Width(s.Fill), s.Gap(1)).Children(func() {
				ui.Text(func() string { return i18n.T("newsession.machine") }).Style(
					s.Padding(8, 12, 4, 12), s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				pick := func(id string) {
					ns.switchMachine(id)
					open.Set(false)
				}
				if len(machines) > 0 || len(sandboxes) > 0 || picked == machineAuto {
					menuRow(app, "newsession-machine-option:auto", func() bool { return picked == machineAuto },
						i18n.T("newsession.machineAuto"), "", nil, func() { pick(machineAuto) })
				}
				menuRow(app, "newsession-machine-option:local", func() bool { return picked == "" },
					i18n.T("newsession.thisMachine"), "", nil, func() { pick("") })
				for _, row := range machines {
					m := row
					if m.Sandbox {
						continue
					}
					offline := m.State != "online"
					menuRow(app, "newsession-machine-option:"+m.Alias, func() bool { return picked == m.Alias },
						machineLabelText(m), "", func() bool { return offline }, func() { pick(m.Alias) })
				}
				for _, row := range machines {
					m := row
					if !m.Sandbox {
						continue
					}
					label := m.HostLabel
					if label == "" {
						label = m.Alias
					}
					offline := m.State != "online"
					if offline {
						label = strings.Replace(i18n.T("newsession.sandboxSilent"), "%s", m.Alias, 1)
					}
					menuRow(app, "newsession-machine-option:"+m.Alias, func() bool { return picked == m.Alias },
						label, "", func() bool { return offline }, func() { pick(m.Alias) })
				}
				if slices.Contains(sandboxes, "e2b") {
					menuRow(app, "newsession-machine-option:e2b", func() bool { return picked == machineSandbox },
						i18n.T("newsession.machineE2b"), "", nil, func() { pick(machineSandbox) })
				} else {
					menuRow(app, "newsession-machine-option:connect-e2b", nil,
						i18n.T("newsession.machineE2bOff"), "", nil, func() {
							open.Set(false)
							feature.OpenConnectors(app, "e2b")
						})
				}
				menuRow(app, "newsession-machine-option:manage", nil,
					i18n.T("newsession.machineManage"), "", nil, func() {
						open.Set(false)
						app.PageArg.Set("machines")
						app.Page.Set("settings")
					})
				if picked == machineAuto || picked == machineSandbox {
					note := i18n.T("newsession.machineAutoNote")
					if picked == machineSandbox {
						note = i18n.T("newsession.machineE2bNote")
					}
					ui.Text(note).Style(
						s.Padding(6, 10, 6, 10), s.FontSize(kit.Type(app).Meta), s.LineHeight(1.45),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}
			})
		})
	}, ui.Placement{Side: ui.SideTop, Align: s.Start, Offset: 6})
}

func agentPlaceChip(app *state.App, ns *session) {
	open := ui.NewSignal(false)
	active := func() bool { return open.Get() }
	label := func() string {
		if ns.engineThere.Get() {
			return i18n.T("newsession.agentThere")
		}
		return i18n.T("newsession.agentHere")
	}
	var anchor ui.Element
	anchor = chipButton(app, "newsession-agent-place-chip", label, func() string {
		return i18n.T("newsession.agentPlace")
	}, active, menuToggle(open), func() {
		iconName := "device-laptop"
		if ns.engineThere.Get() {
			iconName = "cloud-computing"
		}
		icon(iconName).Style(
			s.Width(14), s.Height(14),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Text(label).Style(chipTextStyle(app, active))
	})
	ui.PopoverBase(anchor, open, func(panel ui.Element) {
		panel.Style(popoverStyle(app, 340))
		machineName := ns.remoteMachineName(ns.machine.Peek())
		ui.Dynamic(func() {
			there := ns.engineThere.Get()
			ui.Column().Style(s.Width(s.Fill), s.Gap(1)).Children(func() {
				ui.Text(func() string { return i18n.T("newsession.agentPlace") }).Style(
					s.Padding(8, 12, 4, 12), s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				option := func(key, title, detail string, selected bool, onPick func()) {
					hovered := ui.NewSignal(false)
					row := ui.Column().Key(key).Label(func() string { return title + " · " + detail }).
						KeepFocus().OnHover(hovered.Set)
					composer.BoxButton(row, onPick)
					row.Style(
						s.Width(s.Fill), s.Padding(6, 10), s.Radius(8), s.Gap(2),
						s.Cursor(s.CursorPointer),
						s.Background(func() s.Color {
							p := app.Palette.Get()
							if selected {
								return p.Menu
							}
							if hovered.Get() {
								return p.Hover
							}
							return s.Transparent
						}),
					).Children(func() {
						ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
							ui.Text(title).Style(
								s.FontSize(kit.Type(app).Body), s.FontWeight(s.Medium), s.Grow(1),
								s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
							)
							if selected {
								icon("check").Style(s.Width(14), s.Height(14),
									s.TextColor(func() s.Color { return app.Palette.Get().Accent }))
							}
						})
						ui.Text(detail).Style(
							s.FontSize(kit.Type(app).Meta), s.LineHeight(1.4),
							s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
						)
					})
				}
				option("newsession-agent-place:here", i18n.T("newsession.agentHere"),
					fmt.Sprintf(i18n.T("newsession.agentHereNote"), machineName), !there, func() {
						ns.engineThere.Set(false)
						open.Set(false)
					})
				option("newsession-agent-place:there", i18n.T("newsession.agentThere"),
					fmt.Sprintf(i18n.T("newsession.agentThereNote"), machineName), there, func() {
						ns.engineThere.Set(true)
						open.Set(false)
					})
			})
		})
	}, ui.Placement{Side: ui.SideTop, Align: s.Start, Offset: 6})
}

func moreChip(app *state.App, ns *session) {
	open := ui.NewSignal(false)
	active := func() bool { return open.Get() }
	var anchor ui.Element
	anchor = chipButton(app, "newsession-more", func() string { return i18n.T("newsession.more") },
		func() string { return i18n.T("newsession.more") },
		active, menuToggle(open), func() {
			icon("dots").Style(
				s.Width(15), s.Height(15),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
	ui.PopoverBase(anchor, open, func(panel ui.Element) {
		// rove-web's min-width of 34ch, hung from the chip's right edge.
		panel.Style(popoverStyle(app, 277))
		view := ui.NewSignal("root")
		ui.Show(func() bool { return view.Get() == "later" }, func() {
			back := ui.Row().Key("newsession-later-back").
				Label(func() string { return i18n.T("newsession.later") }).KeepFocus()
			composer.BoxButton(back, func() { view.Set("root") })
			back.Style(s.Width(s.Fill), s.Padding(6, 10), s.Radius(8), s.Gap(6), s.Align(s.Center),
				s.Cursor(s.CursorPointer), s.Hover(s.Background(s.Palette.SurfaceHover))).Children(func() {
				icon("chevron-left").Style(s.Width(14), s.Height(14),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
				ui.Text(func() string { return i18n.T("newsession.later") }).Style(
					s.FontSize(kit.Type(app).Body), s.FontWeight(s.Medium),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			})
			laterField(app, ns, open, func() { view.Set("root") })
		}, func() {
			valueRow(app, "newsession-more-later", i18n.Peek("newsession.later"), "", func() { view.Set("later") }, func() {
				icon("chevron-right").Style(s.Width(10), s.Height(10), s.NoShrink(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
			})
		})
	}, ui.Placement{Side: ui.SideTop, Align: s.End, Offset: 4})
}

func laterField(app *state.App, ns *session, open *ui.Signal[bool], onBack func()) {
	text := ui.NewSignal("")
	var input *ui.TextInputElement
	submit := func() {
		now := ui.Current().Now()
		at := parseStartAt(text.Peek(), now)
		if at == nil {
			ns.clearError()
			ns.errMsg.Set(i18n.T("newsession.laterBad"))
			return
		}
		open.Set(false)
		ns.start(at)
	}
	ui.Row().Style(s.Width(s.Fill), s.Padding(4, 8, 6, 8), s.Gap(6), s.Align(s.Center)).Children(func() {
		input = textField(app, text, "newsession-later-input",
			func() string { return i18n.T("newsession.later") },
			func() string { return i18n.T("newsession.laterPlaceholder") })
		input.AutoFocus()
		input.OnTextKey(func(k ui.TextKey) bool {
			if input != nil && input.Composing() {
				return false
			}
			if k.Key == ui.KeyEscape {
				onBack()
				return true
			}
			if k.Key == ui.KeyEnter && k.Mods == 0 {
				submit()
				return true
			}
			return false
		})
		btn := ui.Button(func() string { return i18n.T("newsession.laterConfirm") }).Key("newsession-later-confirm").
			Disabled(func() bool { return strings.TrimSpace(text.Get()) == "" }).
			OnClick(submit)
		btn.Style(
			s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium), s.Height(32), s.Padding(0, 12), s.Radius(8),
			s.BorderWidth(0), s.Background(s.Palette.Accent), s.TextColor(s.Palette.AccentText),
			s.Hover(s.Background(s.Palette.AccentHover)),
			s.Disabled(s.Opacity(0.5), s.Cursor(s.CursorDefault)),
		)
	})
}

func advancedRow(app *state.App, ns *session) {
	ui.Dynamic(func() {
		open := ns.advanced.Get()
		canSchedule := ns.machine.Get() == "" && !ns.ungrouped.Get() && !ns.shellOn.Get() &&
			!(ns.compareOn.Get() && ns.compareAvailable())
		ui.Row().Style(s.Width(s.Fill), s.MinHeight(32), s.Gap(4), s.Align(s.Start), s.Wrap(true)).Children(func() {
			label := func() string { return i18n.T("newsession.advanced") }
			btn := chipButton(app, "newsession-advanced", label, label, func() bool { return open },
				func() { ns.advanced.Set(!ns.advanced.Peek()) }, func() {
					icon("adjustments-horizontal").Style(
						s.Width(16), s.Height(16),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
					chevron := "chevron-right"
					if open {
						chevron = "chevron-down"
					}
					icon(chevron).Style(
						s.Width(12), s.Height(12),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				})
			btn.Expanded(func() bool { return ns.advanced.Get() })
			if open {
				machineChip(app, ns)
				if ns.machine.Get() != "" {
					agentPlaceChip(app, ns)
				}
				if canSchedule {
					moreChip(app, ns)
				}
			}
		})
	})
}
