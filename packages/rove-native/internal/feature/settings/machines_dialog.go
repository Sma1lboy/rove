package settings

import (
	"fmt"
	"slices"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func registerMachines(r *feature.Registry) {
	r.AddOverlay(machinesOverlay)
	r.AddCommand(feature.Command{
		ID:       "machines.manage",
		Title:    func() string { return i18n.T("machines.manage") },
		Keywords: "machines computers ssh remote sandbox e2b 机器 电脑 远程 沙箱",
		Run:      func(app *state.App) { machinesFor(app).show() },
	})
}

func machinesOverlay(app *state.App, _ *feature.Registry) {
	m := machinesFor(app)
	m.ctx = ui.Current()
	pageDialog(app, m.open, 620, tr("machines.title"), func() { machinesBody(app, m) })
}

func machinesBody(app *state.App, m *machinesModel) {
	everyVisible(ui.Current(), machineListEvery, m.load.reload)
	ui.Watch(func() string { return reachability(app.Payload.Get().Tasks) }, func(now, was string) {
		if was != "" && now != was {
			m.load.reload()
		}
	})
	none := func() bool { return m.load.loaded.Get() == 1 && len(m.load.data.Get().Machines) == 0 }
	ui.Watch(none, func(empty, _ bool) {
		if empty {
			m.adding.Set(true)
		}
	})
	pagePending(app, m.load, "machines", "machines.loadFailed", 2, 40)
	ui.Show(func() bool { return m.load.loaded.Get() == 1 }, func() {
		ui.Column().Style(s.Width(s.Fill)).Children(func() {
			ui.Show(none, func() { metaText(app, tr("machines.none"), mutedTone).Style(s.PaddingBottom(8)) })
			ui.For(m.aliases, func(alias string) string { return alias }, func(alias string) {
				machineView(app, m, m.workFor(alias))
			})
			ui.Column().Style(
				s.Width(s.Fill),
				s.MarginTop(func() float32 { return when(none(), 0, 8) }),
			).Children(func() {
				ui.Show(func() bool { return !none() }, func() {
					ui.Box().Style(s.Width(s.Fill), s.Height(1), s.MarginBottom(8),
						s.Background(paint(app, func(p theme.Palette) s.Color { return p.Line })))
				})
				addMachine(app, m, none)
				newSandboxRow(app, m)
			})
		})
	})
}

func when(cond bool, yes, no float32) float32 {
	if cond {
		return yes
	}
	return no
}

func reachability(tasks []state.Task) string {
	var seen []string
	for _, task := range tasks {
		if task.Machine == nil {
			continue
		}
		if key := fmt.Sprintf("%s:%t", task.Machine.ID, task.Machine.Stale); !slices.Contains(seen, key) {
			seen = append(seen, key)
		}
	}
	return "tasks," + strings.Join(seen, ",")
}

func machineLabel(row machineRow) string {
	name := row.name()
	if row.State == "online" {
		if row.Version != "" {
			return name + " · v" + row.Version
		}
		return name
	}
	word := i18n.T("machines.state." + firstNonEmpty(row.State, "offline"))
	if row.State == "mismatch" {
		if row.Version != "" {
			return name + " · ⚠ v" + row.Version + " (" + word + ")"
		}
		return name + " · ⚠ " + word
	}
	return name + " · " + word
}

func machineView(app *state.App, m *machinesModel, w *machineWork) {
	row := func() machineRow { return m.row(w.alias) }
	online := func() bool { return row().State == "online" }
	groups := func() []taskGroup { return tasksByState(app.Payload.Get().Tasks, w.alias) }
	named := func(key string) func() string {
		return func() string { return tf(key, "machine", row().name()) }
	}
	toggle := func(view string) {
		if w.shown.Peek() == view {
			view = ""
		} else if view == "repos" {
			w.repos.visit()
		}
		w.shown.Set(view)
	}
	checkable := func() bool {
		r, v := row(), w.connect.view.Get()
		return r.Address != "" && (r.State == "offline" || r.State == "unsupported") && (!v.active() || v.added())
	}
	ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Key("machine:" + w.alias).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.MinHeight(36), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.DynamicOn(func() bool { return row().Sandbox }, func(sandbox bool) {
				icon := "device-desktop"
				if sandbox {
					icon = "cloud-computing"
				}
				icons.Icon(icon).Style(s.Width(14), s.Height(14), s.NoShrink(true), s.TextColor(paint(app, subtleTone)))
			})
			ui.Row().Style(s.Grow(1), s.MinWidth(0), s.Wrap(true), s.GapX(8), s.GapY(2), s.Align(s.Baseline)).Children(func() {
				metaText(app, func() string { return machineLabel(row()) }, func(p theme.Palette) s.Color {
					if online() {
						return p.Ink
					}
					return p.Warning
				}).Style(s.MinWidth(0))
				ui.Show(func() bool { return len(groups()) > 0 }, func() {
					pageLink(app, "machine-tasks:"+w.alias, func() string { return groupCounts(groups()) }, nil, func() { toggle("tasks") }).
						Expanded(func() bool { return w.shown.Get() == "tasks" })
				}, func() {
					metaText(app, tr("machines.noTasks"), mutedTone)
				})
				ui.Show(func() bool { r := row(); return r.Address != "" && r.Address != r.name() }, func() {
					metaText(app, func() string { return row().Address }, subtleTone)
				})
			})
			ui.Show(func() bool { r := row(); return r.Behind && !r.Sandbox }, func() {
				pageLink(app, "machine-update:"+w.alias, tr("machines.updateShort"), w.updating.Get, func() { m.update(w) }).
					Tooltip(named("machines.update"))
			})
			ui.Show(checkable, func() {
				pageLink(app, "machine-check:"+w.alias, tr("machines.checkAgain"), nil, func() {
					r := ui.Untrack(row)
					w.connect.send("check", r.Address, map[string]any{"machine": w.alias})
				})
			})
			ui.Show(online, func() {
				kit.IconButton(app, kit.IconButtonProps{Key: "machine-new:" + w.alias, Icon: "edit-box", Label: tr("machines.newHere"), IconSize: 14, OnClick: func() { m.start(w.alias) }})
			})
			kit.MoreMenu(app, "machine-more:"+w.alias, named("machines.more"), func() []kit.MenuAction {
				return machineMenu(m, w, ui.Untrack(row), toggle)
			}, 14)
		})
		machineUnder(app, m, w, row, groups)
	})
}

func machineMenu(m *machinesModel, w *machineWork, row machineRow, toggle func(string)) []kit.MenuAction {
	var items []kit.MenuAction
	if row.State == "online" {
		label := "machines.repos"
		if w.shown.Peek() == "repos" {
			label = "machines.hideRepos"
		}
		items = append(items, kit.MenuAction{Label: i18n.Peek(label), Run: func() { toggle("repos") }})
	}
	if row.Sandbox {
		if w.closing.Peek() == "" {
			items = append(items, kit.MenuAction{Label: i18n.Peek("machines.closeSandbox"), Danger: true, Run: func() { w.closing.Set("ask") }})
		}
		return items
	}
	return append(items,
		kit.MenuAction{Label: i18n.Peek("machines.rename"), Run: func() { w.manage("rename", row) }},
		kit.MenuAction{Label: i18n.Peek("machines.remove"), Danger: true, Run: func() { w.manage("remove", row) }},
	)
}

func machineUnder(app *state.App, m *machinesModel, w *machineWork, row func() machineRow, groups func() []taskGroup) {
	connecting := func() bool {
		v := w.connect.view.Get()
		return row().State != "online" && v.active() && !v.added()
	}
	notes := []struct {
		text func() string
		tone func(p theme.Palette) s.Color
	}{
		{func() string { return reasonText(row().Reason) }, mutedTone},
		{func() string {
			r := row()
			if r.State != "mismatch" || r.Version == "" || r.Behind {
				return ""
			}
			return tf("machines.hubOlder", "machine", r.name())
		}, mutedTone},
		{func() string {
			if r := row(); r.CloseFailed != "" {
				return tf("machines.closeStuck", "message", r.CloseFailed)
			}
			return ""
		}, warningTone},
		{func() string {
			if w.updating.Get() {
				return tf("machines.updating", "machine", row().name())
			}
			return w.note.Get()
		}, mutedTone},
	}
	anything := func() bool {
		for _, note := range notes {
			if note.text() != "" {
				return true
			}
		}
		return connecting() || w.managing.Get() != "" || w.closing.Get() == "ask" || w.shown.Get() != ""
	}
	ui.Show(anything, func() {
		ui.Column().Style(s.Width(s.Fill), s.MarginTop(-6), s.Gap(4), s.Padding(0, 0, 6, 22)).Children(func() {
			for _, note := range notes {
				ui.Show(func() bool { return note.text() != "" }, func() { metaText(app, note.text, note.tone) })
			}
			ui.Show(connecting, func() { connectSteps(app, w.connect, "machine-connect:"+w.alias) })
			ui.Show(func() bool { return w.managing.Get() == "rename" }, func() { renameMachine(app, m, w) })
			ui.Show(func() bool { return w.managing.Get() == "remove" }, func() { removeMachine(app, m, w, row) })
			ui.Show(func() bool { return w.closing.Get() == "ask" }, func() {
				pageConfirm(app, "machine-close:"+w.alias, nil, tr("machines.closeSandboxBody"), tr("machines.closeSandboxYes"), true,
					func() bool { return false }, func() { w.closing.Set("") }, func() { m.closeSandbox(w) })
			})
			ui.Show(func() bool { return w.shown.Get() == "tasks" }, func() { machineTasks(app, m, groups) })
			ui.Show(func() bool { return w.shown.Get() == "repos" }, func() { machineRepos(app, w) })
		})
	})
}

func newSandboxRow(app *state.App, m *machinesModel) {
	ui.Show(func() bool { return slices.Contains(m.load.data.Get().Sandboxes, "e2b") }, func() {
		ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
			pageIconRow(app, "machine-new-sandbox", "cloud-computing", tr("machines.newSandbox"), m.sandboxBusy.Get, m.newSandbox)
			ui.Show(func() bool { return m.sandboxNote.Get() != "" }, func() {
				metaText(app, m.sandboxNote.Get, mutedTone)
			})
		})
	})
}
