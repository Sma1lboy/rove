package settings

import (
	"slices"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func machineText(prefix, id string) string {
	key := prefix + id
	if id == "" || !i18n.Has("en", key) {
		return ""
	}
	return i18n.T(key)
}

func reasonText(reason string) string { return machineText("machines.reason.", reason) }

func nextText(step *connectStep) string {
	id := step.Reason
	if id == "auth-denied" && step.Command != nil {
		id += "-" + step.Command.On
	}
	return strings.ReplaceAll(machineText("machines.next.", id), "{machine}", step.Target)
}

func connectSteps(app *state.App, c *connector, key string) {
	ui.DynamicOn(c.view.Get, func(v connectView) {
		if !v.active() {
			return
		}
		ui.Column().Style(insetBox(app), s.MarginTop(8), s.Gap(8)).Key(key).Children(func() {
			switch {
			case v.doing != "":
				ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
					ui.Spinner().Style(s.Width(12), s.Height(12), s.NoShrink(true), s.TextColor(paint(app, mutedTone)))
					metaText(app, func() string { return tf("machines.doing."+v.doing, "machine", v.at) }, mutedTone).
						Style(s.Grow(1), s.MinWidth(0))
				})
			case v.step != nil:
				connectStepText(app, v.step)
				connectActions(func() { connectButtons(app, c, v.step, key) })
			default:
				metaText(app, func() string { return tf("machines.connectFailed", "message", v.err) }, errorTone).Selectable()
				connectActions(func() { pageLink(app, key+":again", tr("machines.checkAgain"), nil, c.again) })
			}
		})
	})
}

func connectActions(buttons func()) {
	ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.GapX(16), s.GapY(4), s.PaddingTop(2), s.Align(s.Center)).Children(buttons)
}

func connectStepText(app *state.App, step *connectStep) {
	switch step.Step {
	case "added":
		key := "machines.added"
		if step.Already {
			key = "machines.alreadyAdded"
		}
		metaText(app, func() string { return tf(key, "machine", step.Alias) }, inkTone)
		return
	case "host-key":
		metaText(app, func() string { return tf("machines.hostKey", "machine", step.Target) }, inkTone)
		briefBox(app, strings.Join(step.Fingerprints, "\n"))
		codeNote(app, tr("machines.hostKeyHow"), mutedTone)
		return
	}
	metaText(app, func() string {
		return step.Target + ": " + firstNonEmpty(reasonText(step.Reason), step.Reason)
	}, errorTone).Selectable()
	if ui.Untrack(func() bool { return nextText(step) != "" }) {
		codeNote(app, func() string { return nextText(step) }, mutedTone)
	}
	if step.Command != nil {
		briefBox(app, step.Command.Text)
	}
	if step.Detail != "" {
		briefBox(app, step.Detail)
	}
	if step.Fix != nil {
		metaText(app, func() string { return tf("machines.fixRuns", "machine", step.Target) }, mutedTone)
		briefBox(app, step.Fix.Runs)
	}
}

func connectButtons(app *state.App, c *connector, step *connectStep, key string) {
	switch step.Step {
	case "added":
		kit.Button(app, kit.ButtonProps{Key: key + ":new", Label: tr("machines.newHere"), Tone: kit.Primary, OnClick: func() { c.m.start(step.Alias) }})
		return
	case "host-key":
		kit.Button(app, kit.ButtonProps{Key: key + ":trust", Label: tr("machines.trust"), Tone: kit.Primary, OnClick: func() { c.trust(slices.Clone(step.Fingerprints)) }})
		return
	}
	if fix := step.Fix; fix != nil {
		kit.Button(app, kit.ButtonProps{Key: key + ":fix", Label: func() string { return tf("machines.fix."+fix.ID, "machine", step.Target) }, Tone: kit.Primary, Height: 24, OnClick: func() { c.fix(fix.ID) }})
	}
	if step.Reason != "bad-address" {
		pageLink(app, key+":again", tr("machines.checkAgain"), nil, c.again)
	}
	if step.Command != nil {
		pageCopyButton(app, key+":copy", tr("machines.copyCommand"), tr("machines.copyDone"), step.Command.Text)
	}
}

func addMachine(app *state.App, m *machinesModel, first func() bool) {
	ui.Show(func() bool { return m.adding.Get() || first() }, func() { addMachineForm(app, m, first) }, func() {
		pageIconRow(app, "machine-add", "add", tr("machines.add"), nil, func() { m.adding.Set(true) })
	})
}

func addMachineForm(app *state.App, m *machinesModel, first func() bool) {
	typed := func() string { return strings.TrimSpace(m.address.Get()) }
	start := func(target string) {
		if target == "" || m.add.view.Peek().doing != "" {
			return
		}
		m.address.Set(target)
		m.add.send("check", target, map[string]any{"target": target})
	}
	submit := func() { start(strings.TrimSpace(m.address.Peek())) }
	offered := func() []sshHost {
		if m.add.view.Get().active() {
			return nil
		}
		var hosts []sshHost
		for _, host := range m.hosts.data.Get().Hosts {
			if len(hosts) < sshHostsShown && strings.Contains(strings.ToLower(host.Host), strings.ToLower(typed())) {
				hosts = append(hosts, host)
			}
		}
		return hosts
	}
	ui.Column().Style(s.Width(s.Fill), s.Gap(8), s.Padding(8, 0)).Children(func() {
		metaText(app, tr("machines.address"), mutedTone)
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
			input := ui.TextInput(m.address)
			input.Placeholder("me@studio.local").MaxLength(300).Autocorrect(false).Capitalize(ui.CapitalizeNone)
			input.OnSubmit(submit).OnChange(m.add.clear)
			input.Key("machine-address").Label(tr("machines.address")).Disabled(m.add.busy).Style(pageInputStyle(app, false))
			ui.DynamicOn(func() bool { return m.add.view.Get().active() }, func(asked bool) {
				kit.Button(app, kit.ButtonProps{Key: "machine-connect", Label: tr("machines.connect"), Tone: kit.PrimaryIf(!asked), Height: 32, Disabled: func() bool { return typed() == "" || m.add.busy() }, OnClick: submit})
			})
			input.AutoFocus()
		})
		codeNote(app, tr("machines.addressHint"), mutedTone)
		ui.Show(func() bool { return len(offered()) > 0 }, func() {
			codeNote(app, tr("machines.fromSshConfig"), mutedTone)
			ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(4)).Children(func() {
				ui.For(offered, func(host sshHost) string { return host.Host }, func(host sshHost) { hostChip(app, host, start) })
			})
		})
		connectSteps(app, m.add, "machine-connect-steps")
		ui.Show(func() bool { return !first() }, func() {
			pageLink(app, "machine-add-hide", tr("machines.hide"), m.add.busy, func() {
				m.add.clear()
				m.address.Set("")
				m.adding.Set(false)
			}).Style(s.AlignSelf(s.Start))
		})
	})
}

func hostChip(app *state.App, host sshHost, start func(string)) {
	hovered := ui.NewSignal(false)
	chip := bareButton("machine-host:"+host.Host, func() string { return host.Host }, nil, func() { start(host.Host) })
	if host.Address != "" {
		chip.Tooltip(host.Address)
	}
	chip.OnHover(hovered.Set).Style(
		s.Padding(4, 12), s.Radius(8), s.BorderWidth(1),
		s.BorderColor(paint(app, func(p theme.Palette) s.Color { return p.Line })),
		s.Background(paint(app, func(p theme.Palette) s.Color {
			if hovered.Get() {
				return p.Hover
			}
			return s.Transparent
		})),
	).Children(func() {
		metaText(app, func() string { return host.Host }, mutedTone).Style(s.FontWeight(s.Medium))
	})
}

func renameMachine(app *state.App, m *machinesModel, w *machineWork) {
	ui.Column().Style(s.Width(s.Fill), s.Gap(8), s.PaddingTop(8)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
			save := func() { m.saveName(w) }
			input := ui.TextInput(w.rename)
			input.Placeholder(w.alias).MaxLength(40).OnSubmit(save)
			input.Key("machine-name:" + w.alias).Label(tr("machines.name")).OnKey(func(k ui.KeyEvent) bool {
				if k.Key != ui.KeyEscape || k.Mods != 0 || input.Composing() {
					return false
				}
				w.stopManaging()
				return true
			}).Style(pageInputStyle(app, false))
			kit.Button(app, kit.ButtonProps{Key: "machine-name-cancel:" + w.alias, Label: tr("settings.cancel"), OnClick: w.stopManaging})
			kit.Button(app, kit.ButtonProps{Key: "machine-name-save:" + w.alias, Label: tr("machines.save"), Tone: kit.Primary, Disabled: w.busy.Get, OnClick: save})
			input.AutoFocus()
		})
		pageErrorLine(app, w.err.Get)
	})
}

func removeMachine(app *state.App, m *machinesModel, w *machineWork, row func() machineRow) {
	name := func() string { return row().name() }
	pageConfirm(app, "machine-remove:"+w.alias,
		func() string { return tf("machines.removeTitle", "machine", name()) },
		func() string { return m.removalBody(w.alias, name()) },
		tr("machines.removeYes"), true, w.busy.Get, w.stopManaging,
		func() { m.remove(w, ui.Untrack(name)) })
	pageErrorLine(app, w.err.Get)
}
