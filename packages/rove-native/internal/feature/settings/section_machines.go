package settings

import (
	"context"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func init() {
	registerSection(sectionDef{
		id:     "machines",
		icon:   "monitor",
		view:   machinesView,
		search: machinesSearch,
	})
}

func machinesSearch() []searchRow {
	return []searchRow{
		{id: "machines.list", labelKey: "settings.machines.add", keywords: "machines computers ssh remote sandbox 电脑 远程"},
	}
}

type machineRow struct {
	Alias       string  `json:"alias"`
	HostLabel   string  `json:"hostLabel"`
	Address     string  `json:"address"`
	State       string  `json:"state"`
	Version     *string `json:"version"`
	Reason      string  `json:"reason"`
	Behind      bool    `json:"behind"`
	Sandbox     bool    `json:"sandbox"`
	Relay       bool    `json:"relay"`
	CloseFailed string  `json:"closeFailed"`
}

type machinesReply struct {
	Machines  []machineRow `json:"machines"`
	Sandboxes []string     `json:"sandboxes"`
}

type machineStep struct {
	Step         string   `json:"step"`
	Alias        string   `json:"alias"`
	Version      *string  `json:"version"`
	Target       string   `json:"target"`
	Fingerprints []string `json:"fingerprints"`
	Reason       string   `json:"reason"`
	Detail       string   `json:"detail"`
}

type machinesState struct {
	ctx           *ui.Context
	load          *loader[machinesReply]
	addTarget     *ui.Signal[string]
	busy          *ui.Signal[bool]
	err           *ui.Signal[string]
	addAsk        *ui.Signal[bool]
	hostKeyOpen   *ui.Signal[bool]
	pendingTarget string
	pendingPrints []string
	confirmOpen   *ui.Signal[bool]
	confirmKind   *ui.Signal[string]
	confirmID     *ui.Signal[string]
	confirmName   *ui.Signal[string]
	renameOpen    *ui.Signal[bool]
	renameID      *ui.Signal[string]
	renameName    *ui.Signal[string]
}

func machinesFor(m *model) *machinesState {
	return m.stateOf("machines", func() any {
		app := m.app
		return &machinesState{
			load:        newLoader[machinesReply](app, "machines.list", nil),
			addTarget:   ui.NewSignal(""),
			busy:        ui.NewSignal(false),
			err:         ui.NewSignal(""),
			addAsk:      ui.NewSignal(false),
			hostKeyOpen: ui.NewSignal(false),
			confirmOpen: ui.NewSignal(false),
			confirmKind: ui.NewSignal(""),
			confirmID:   ui.NewSignal(""),
			confirmName: ui.NewSignal(""),
			renameOpen:  ui.NewSignal(false),
			renameID:    ui.NewSignal(""),
			renameName:  ui.NewSignal(""),
		}
	}).(*machinesState)
}

func (ms *machinesState) toast(msg string) {
	if msg == "" || ms.ctx == nil {
		return
	}
	ms.ctx.AddToast(ui.Toast{Title: msg, Type: "error"})
}

func (ms *machinesState) run(op string, args map[string]any, ok func()) {
	ms.busy.Set(true)
	ms.err.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()
		err := ms.load.app.Client.Request(ctx, op, args, nil)
		ms.load.app.Post(func() {
			ms.busy.Set(false)
			if err != nil {
				msg := errorText(err)
				ms.err.Set(msg)
				ms.toast(msg)
				ms.load.reload()
				return
			}
			ms.load.reload()
			if ok != nil {
				ok()
			}
		})
	}()
}

func (ms *machinesState) add(target string, trust []string) {
	args := map[string]any{"target": target}
	if len(trust) > 0 {
		args["trust"] = trust
	}
	ms.busy.Set(true)
	ms.err.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
		defer cancel()
		var step machineStep
		err := ms.load.app.Client.Request(ctx, "machines.add", args, &step)
		ms.load.app.Post(func() {
			ms.busy.Set(false)
			if err != nil {
				msg := errorText(err)
				ms.err.Set(msg)
				ms.toast(msg)
				ms.load.reload()
				return
			}
			switch step.Step {
			case "added":
				ms.err.Set("")
				ms.addTarget.Set("")
				if ms.ctx != nil {
					ms.ctx.AddToast(ui.Toast{Title: i18n.Peek("settings.machines.added")})
				}
			case "host-key":
				if len(trust) > 0 && equalStrings(trust, step.Fingerprints) {
					msg := tfp("settings.machines.addFailed", "reason", i18n.Peek("settings.machines.hostKeyAsk"))
					ms.err.Set(msg)
					ms.toast(msg)
					return
				}
				ms.pendingTarget = step.Target
				if ms.pendingTarget == "" {
					ms.pendingTarget = target
				}
				ms.pendingPrints = append([]string(nil), step.Fingerprints...)
				ms.hostKeyOpen.Set(true)
			default:
				reason := step.Reason
				if reason == "" {
					reason = step.Detail
				}
				msg := tfp("settings.machines.addFailed", "reason", reason)
				ms.err.Set(msg)
				ms.toast(msg)
			}
			ms.load.reload()
		})
	}()
}

func equalStrings(a, b []string) bool {
	return strings.Join(a, "\x00") == strings.Join(b, "\x00")
}

func machinesView(app *state.App, m *model) {
	sz := typeScale(app)
	ms := machinesFor(m)
	if c := ui.Current(); c != nil {
		ms.ctx = c
	}
	ms.load.ensure()

	confirmDialog(app, "machines-add-confirm", ms.addAsk,
		func() string { return i18n.T("settings.machines.add") },
		func() string { return tf("settings.machines.addAsk", "target", strings.TrimSpace(ms.addTarget.Get())) },
		func() string { return i18n.T("settings.machines.addAction") }, false,
		func() {
			if target := strings.TrimSpace(ms.addTarget.Peek()); target != "" {
				ms.add(target, nil)
			}
		})
	confirmDialog(app, "machines-hostkey", ms.hostKeyOpen,
		func() string { return i18n.T("settings.machines.add") },
		func() string {
			body := tf("settings.machines.hostKey", "prints", strings.Join(ms.pendingPrints, ", "))
			return body + "\n" + i18n.T("settings.machines.hostKeyAsk")
		},
		func() string { return i18n.T("settings.machines.trustContinue") }, false,
		func() { ms.add(ms.pendingTarget, ms.pendingPrints) })
	confirmDialog(app, "machines-confirm", ms.confirmOpen,
		func() string {
			switch ms.confirmKind.Get() {
			case "update":
				return i18n.T("settings.machines.update")
			case "close":
				return i18n.T("settings.machines.sandboxClose")
			default:
				return i18n.T("settings.machines.remove")
			}
		},
		func() string {
			name := ms.confirmName.Get()
			switch ms.confirmKind.Get() {
			case "update":
				return tf("settings.machines.updateAsk", "name", name)
			case "close":
				return tf("settings.machines.sandboxCloseAsk", "name", name)
			default:
				return tf("settings.machines.removeAsk", "name", name)
			}
		},
		func() string {
			switch ms.confirmKind.Get() {
			case "update":
				return i18n.T("settings.machines.update")
			case "close":
				return i18n.T("settings.machines.sandboxClose")
			default:
				return i18n.T("settings.machines.remove")
			}
		}, true, func() {
			alias := ms.confirmID.Peek()
			switch ms.confirmKind.Peek() {
			case "update":
				ms.run("machines.update", map[string]any{"machine": alias}, nil)
			case "close":
				ms.run("machines.sandboxClose", map[string]any{"machine": alias}, nil)
			default:
				ms.run("machines.remove", map[string]any{"machine": alias}, nil)
			}
		})

	machinesRenameDialog(app, ms)

	settingGroup(app, "", func() {
		ui.Show(func() bool { return ms.load.loaded.Get() == 1 }, func() {
			rows := func() []machineRow { return ms.load.data.Get().Machines }
			ui.Show(func() bool { return len(rows()) == 0 }, func() {
				ui.Row().Style(s.Width(s.Fill), s.Padding(10, 14)).Children(func() {
					ui.Text(tr("settings.machines.empty")).Style(
						s.FontSize(sz.Meta),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
			}, func() {
				ui.For(rows, func(r machineRow) string { return r.Alias }, func(r machineRow) {
					withDivider(app, func() bool {
						list := ms.load.data.Get().Machines
						return len(list) == 0 || list[0].Alias == r.Alias
					}, func() { machinesRow(app, ms, r) })
				})
			})
		}, func() {
			ui.Column().Style(s.Padding(10, 14)).Children(func() {
				loaderStatus(app, ms.load, "machines", "settings.about.loadFailed", func() { ms.load.reset() })
			})
		})
	})

	settingGroup(app, "", func() {
		settingRow(app, "machines.add", tr("settings.machines.add"), nil, func() {
			input := ui.TextInput(ms.addTarget)
			input.Placeholder(tr("settings.machines.addPlaceholder"))
			input.Label(tr("settings.machines.add"))
			input.OnSubmit(func() {
				if strings.TrimSpace(ms.addTarget.Peek()) != "" {
					ms.addAsk.Set(true)
				}
			})
			input.Key("machines-add-target").Style(s.Of(inputStyle(app), s.Width(260)))
			settingButton(app, "machines-add-button", tr("settings.machines.addAction"), true,
				func() bool {
					if ms.busy.Get() {
						return true
					}
					return strings.TrimSpace(ms.addTarget.Get()) == ""
				}, func() { ms.addAsk.Set(true) })
			squareIconButton(app, "machines-refresh", "repeat", tr("settings.machines.refresh"),
				func() { ms.load.reload() })
		})
	})
	ui.Show(func() bool { return ms.err.Get() != "" }, func() {
		ui.Text(func() string { return ms.err.Get() }).Style(
			s.FontSize(sz.Meta), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Error }),
		)
	}, func() {})
}

func machinesRow(app *state.App, ms *machinesState, r machineRow) {
	sz := typeScale(app)
	name := r.HostLabel
	if name == "" {
		name = r.Alias
	}
	hint := func() string {
		var bits []string
		state := r.State
		if state == "" {
			state = "offline"
		}
		bits = append(bits, i18n.T("settings.machines.state_"+state))
		if r.Version != nil && *r.Version != "" {
			bits = append(bits, tf("settings.machines.version", "version", *r.Version))
		}
		if r.Behind {
			bits = append(bits, i18n.T("settings.machines.behind"))
		}
		if r.Sandbox {
			bits = append(bits, i18n.T("settings.machines.sandbox"))
		}
		if r.Relay {
			bits = append(bits, i18n.T("settings.machines.relay"))
		}
		if r.Address != "" {
			bits = append(bits, r.Address)
		}
		if r.Reason != "" {
			bits = append(bits, r.Reason)
		}
		return strings.Join(bits, " · ")
	}
	ui.Row().Style(
		s.Width(s.Fill), s.MinHeight(52), s.Padding(10, 14), s.Gap(16),
		s.Align(s.Center), s.Wrap(true), s.Justify(s.SpaceBetween),
	).Key("machines.item:" + r.Alias).Children(func() {
		ui.Column().Style(s.Grow(1), s.MinWidth(140), s.Gap(2)).Children(func() {
			ui.Text(func() string { return name }).Style(
				s.FontSize(sz.Body), s.FontWeight(s.Medium), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Row().Style(s.Align(s.Start), s.Gap(5)).Children(func() {
				ui.Box().Style(
					s.Width(6), s.Height(6), s.Radius(3), s.Shrink(0),
					s.Background(func() s.Color {
						p := app.Palette.Get()
						switch r.State {
						case "online":
							return p.Success
						case "connecting":
							return p.Warning
						case "mismatch", "unsupported":
							return p.Error
						}
						return p.Subtle
					}),
				)
				ui.Text(hint).Style(
					s.FontSize(sz.Meta), s.Grow(1), s.MinWidth(0), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
		})
		ui.Row().Style(s.Align(s.Center), s.Gap(6), s.Shrink(0), s.Justify(s.End)).Children(func() {
			ui.Show(func() bool { return r.State == "online" }, func() {
				mutedLinkButton(app, "machines-update:"+r.Alias, tr("settings.machines.update"), func() {
					ms.confirmKind.Set("update")
					ms.confirmID.Set(r.Alias)
					ms.confirmName.Set(name)
					ms.confirmOpen.Set(true)
				})
			}, func() {})
			mutedLinkButton(app, "machines-rename:"+r.Alias, tr("settings.machines.rename"), func() {
				ms.renameID.Set(r.Alias)
				ms.renameName.Set(name)
				ms.renameOpen.Set(true)
			})
			labelKey := "settings.machines.remove"
			kind := "remove"
			if r.Sandbox {
				labelKey = "settings.machines.sandboxClose"
				kind = "close"
			}
			dangerLinkButton(app, "machines-remove:"+r.Alias, tr(labelKey), func() {
				ms.confirmKind.Set(kind)
				ms.confirmID.Set(r.Alias)
				ms.confirmName.Set(name)
				ms.confirmOpen.Set(true)
			})
		})
	})
}

func machinesRenameDialog(app *state.App, ms *machinesState) {
	sz := typeScale(app)
	ui.Dialog(ms.renameOpen, func(panel ui.Element) {
		panel.Style(
			s.Width(420), s.MaxWidth(s.Percent(100)), s.Padding(20), s.Gap(12), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		ui.Text(tr("settings.machines.renameTitle")).Style(
			s.FontSize(sz.Title), s.FontWeight(s.Semibold), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		input := ui.TextInput(ms.renameName)
		input.Placeholder(tr("settings.machines.renameField"))
		input.Label(tr("settings.machines.renameField"))
		save := func() {
			ms.renameOpen.Set(false)
			ms.run("machines.rename", map[string]any{
				"machine": ms.renameID.Peek(),
				"name":    strings.TrimSpace(ms.renameName.Peek()),
			}, nil)
		}
		input.OnSubmit(save)
		input.Key("machines-rename-input").Style(s.Of(inputStyle(app), s.Width(s.Fill)))
		input.Focus()
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.End), s.Gap(8), s.Align(s.Center)).Children(func() {
			settingButton(app, "machines-rename-cancel", tr("settings.cancel"), false, nil, func() {
				ms.renameOpen.Set(false)
			})
			settingButton(app, "machines-rename-save", tr("settings.machines.save"), true, nil, save)
		})
	})
}
