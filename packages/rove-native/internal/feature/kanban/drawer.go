package kanban

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

var statuses = []string{"open", "doing", "hold", "done"}

func drawerDialog(app *state.App, m *Model) {
	ui.Dialog(m.DrawerOpen, func(panel ui.Element) {
		create, issue := m.create, m.issue
		linked := ""
		if !create {
			linked = issue.TaskID
		}
		startable := create || linked == "" && issue.Status != "done"
		sz := kit.Type(app)
		title := func() string {
			if create {
				return i18nT("kanban.newCard")
			}
			return "#" + itoa(issue.ID)
		}
		busy := m.DrawerBusy.Get
		commit := m.CommitDrawer
		panel = panel.OnFileDrop(func(files []string) { m.AttachPaths(files) })
		panel.Label(title).Style(kit.Panel(app, 620), s.MaxHeight(s.Percent(76)))
		ui.Shortcut(ui.Cmd, ui.KeyS, func() {
			if create {
				m.SaveOnly()
			}
		})
		ui.Shortcut(ui.Ctrl, ui.KeyEnter, commit)
		ui.Shortcut(ui.Cmd, ui.KeyEnter, commit)
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Text(title).Style(
				s.FontSize(sz.Title), s.FontWeight(s.Semibold), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			kit.CloseButton(app, "kanban-form-close", m.CloseDrawerRequest)
		})
		ui.ScrollView().Style(s.MinHeight(0), s.Width(s.Fill), s.Gap(16), s.Padding(0, 8, 0, 0)).Children(func() {
			if !create {
				statusHead(app, m, issue)
			}
			var titleField, description ui.Element
			field(app, "kanban.detail.titleLabel", "", func() {
				titleField = ui.TextInput(m.FormTitle).MaxLength(300).OnChange(m.ClearComposerErr).
					OnSubmit(func() { description.Focus() }).Style(inputStyle(app)).Key("kanban-form-title").
					Label(tr("kanban.detail.titleLabel"))
			})
			ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
				ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
					fieldLabel(app, "kanban.detail.description")
					muted(app, func() string { return capital(i18nT("kanban.detail.attachHint")) }).Style(s.Grow(1), s.MinWidth(0))
					ui.Show(func() bool { return m.Uploading.Get() > 0 }, func() { muted(app, kit.Fixed("…")) }, func() {})
				})
				area := ui.TextArea(m.FormBody)
				area.Lines(8, 14).OnChange(m.ClearComposerErr)
				area.OnPaste(m.PasteIntoBody)
				area.Placeholder(tr("kanban.detail.noDescription"))
				area.Style(
					s.Width(s.Fill), s.MinHeight(160), s.MaxHeight(300), s.Padding(10, 12), s.Radius(8),
					s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
					s.Focused(s.BorderColor(s.Palette.Focus)),
					s.Background(func() s.Color { return app.Palette.Get().Inset }),
					s.Font(theme.MonoFont), s.FontSize(sz.Body), s.LineHeight(1.45),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					s.PlaceholderColor(func() s.Color { return app.Palette.Get().Muted }),
				).Key("kanban-form-body").Label(tr("kanban.detail.description")).OnKey(func(ev ui.KeyEvent) bool {
					if ev.Key != ui.KeyEnter || ev.Mods != ui.Cmd && ev.Mods != ui.Ctrl {
						return false
					}
					commit()
					return true
				})
				description = area.Element
			})
			var first ui.Element
			if !create {
				field(app, "kanban.detail.statusLabel", "←/→", func() {
					picks := make([]kit.Pick, len(statuses))
					for i, st := range statuses {
						picks[i] = kit.Pick{Value: st, Label: func() string { return capital(i18nT("kanban.status." + st)) }}
					}
					kit.Chips(app, kit.ChipsProps{
						Key: "kanban-form-status", Label: tr("kanban.detail.statusLabel"), Value: m.FormStatus.Get, Picks: picks, Disabled: busy,
						OnPick: func(v string) { m.FormStatus.Set(v); m.ClearComposerErr() },
					})
				})
			}
			if startable {
				first = startFields(app, m, create)
			}
			if linked != "" {
				errorLine(app, m)
				field(app, "kanban.detail.sessionLabel", "", func() {
					ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
						first = kit.Button(app, kit.ButtonProps{Key: "kanban-form-open", Label: tr("kanban.detail.openAction"), Tone: kit.Primary, Disabled: busy, OnClick: commit})
						kit.Link(app, "kanban-form-unlink", tr("kanban.detail.unlinkAction"), m.UnlinkDrawer)
					})
				})
				ui.Dynamic(func() { eventsFeed(app, m, linked) })
				legend(app, "kanban.detail.openLegend")
			} else {
				if !create && !startable {
					muted(app, tr("kanban.detail.doneNote"))
				}
				errorLine(app, m)
			}
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Justify(s.End)).Children(func() {
				save := func() {
					kit.Button(app, kit.ButtonProps{Key: "kanban-form-save", Label: tr("kanban.storySave"), Height: 32, Disabled: busy, OnClick: m.SaveOnly})
				}
				if create {
					save()
					kit.Button(app, kit.ButtonProps{Key: "kanban-form-commit", Label: tr("kanban.storySaveStart"), Height: 32, Tone: kit.Primary, Disabled: busy, OnClick: commit})
					return
				}
				ui.Show(func() bool { return m.DrawerErr.Get() != "" }, save, func() {})
				if startable {
					kit.Button(app, kit.ButtonProps{Key: "kanban-form-commit", Label: tr("kanban.storyStart"), Height: 32, Tone: kit.Primary, Disabled: busy, OnClick: commit})
				}
			})
			if create || !startable && linked == "" {
				titleField.AutoFocus()
			} else {
				first.AutoFocus()
			}
		})
	})
	ui.Watch(m.DrawerOpen.Get, func(open, _ bool) {
		if !open && m.drawerLive {
			m.DrawerOpen.Set(true)
			m.CloseDrawerRequest()
		}
	})
}

func startFields(app *state.App, m *Model, create bool) ui.Element {
	busy := m.DrawerBusy.Get
	field(app, "kanban.detail.engine", "", func() {
		ui.Dynamic(func() {
			_ = m.Engines.Get()
			_ = m.Picked.Get()
			label := m.engineLabel(m.FormEngine.Get())
			kit.Dropdown(app, "kanban-form-engine", kit.Fixed(label), m.engineMenu)
		})
	})
	pick := func(sig *ui.Signal[string]) func(string) {
		return func(v string) {
			sig.Set(v)
			m.ClearComposerErr()
		}
	}
	var chosen ui.Element
	field(app, "kanban.detail.workspace", "↑/↓", func() {
		chosen = kit.Chips(app, kit.ChipsProps{
			Key: "kanban-form-placement", Label: tr("kanban.detail.workspace"), Value: m.FormPlacement.Get, Column: true,
			Picks: []kit.Pick{
				{Value: "worktree", Label: tr("kanban.detail.placement.worktree")},
				{Value: "project", Label: tr("kanban.detail.placement.project")},
			},
			Disabled: busy, OnPick: pick(m.FormPlacement), OnEnter: m.CommitDrawer,
		})
	})
	field(app, "kanban.detail.jumpLabel", "←/→", func() {
		kit.Chips(app, kit.ChipsProps{
			Key: "kanban-form-jump", Label: tr("kanban.detail.jumpLabel"),
			Value: func() string {
				if m.FormJump.Get() {
					return "follow"
				}
				return "stay"
			},
			Picks: []kit.Pick{
				{Value: "stay", Label: tr("kanban.detail.jump.stay")},
				{Value: "follow", Label: tr("kanban.detail.jump.follow")},
			},
			Disabled: busy, OnPick: func(v string) { m.FormJump.Set(v == "follow") }, OnEnter: m.CommitDrawer,
		})
	})
	if create {
		legend(app, "kanban.detail.createLegend")
	} else {
		legend(app, "kanban.detail.startLegend")
	}
	return chosen
}

func statusHead(app *state.App, m *Model, issue Issue) {
	ui.Row().Style(s.Width(s.Fill), s.Gap(16), s.Align(s.Center), s.Wrap(true)).Children(func() {
		ui.Text(func() string { return capital(i18nT("kanban.status." + m.FormStatus.Get())) }).Style(
			s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium), s.SingleLine(true),
			s.TextColor(func() s.Color { return statusTone(app, m.FormStatus.Get()) }),
		)
		muted(app, func() string { return fill("kanban.detail.created", "date", issue.Created) })
		if issue.TaskID != "" {
			muted(app, tr("kanban.detail.linked")).Style(s.TextColor(func() s.Color { return app.Palette.Get().Accent }))
		}
	})
}

func statusTone(app *state.App, status string) s.Color {
	pal := app.Palette.Get()
	switch status {
	case "done":
		return pal.Success
	case "hold":
		return pal.Warning
	case "doing":
		return pal.Accent
	}
	return pal.Muted
}

func errorLine(app *state.App, m *Model) {
	ui.Show(func() bool { return m.DrawerErr.Get() != "" }, func() {
		muted(app, m.DrawerErr.Get).Style(s.TextColor(func() s.Color { return app.Palette.Get().Error }))
	}, func() {})
}

func fieldLabel(app *state.App, key string) {
	ui.Text(tr(key)).Style(
		s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Semibold), s.SingleLine(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func field(app *state.App, key, hint string, content func()) {
	ui.Column().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Start)).Children(func() {
		ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
			fieldLabel(app, key)
			if hint != "" {
				muted(app, kit.Fixed(hint))
			}
		})
		content()
	})
}

func inputStyle(app *state.App) s.Attr {
	return s.Of(
		s.Width(s.Fill), s.Height(34), s.Padding(0, 10), s.Radius(8),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Focused(s.BorderColor(s.Palette.Focus)),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.FontSize(kit.Type(app).Body), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		s.PlaceholderColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func eventsFeed(app *state.App, m *Model, taskID string) {
	loaded := m.EventsFor.Get() == taskID && m.EventsLoaded.Get()
	events := m.Events.Get()
	failed := m.EventsErr.Get() != ""
	field(app, "kanban.detail.eventsLabel", "", func() {
		switch {
		case !loaded:
			muted(app, tr("kanban.detail.eventsLoading"))
		case failed || len(events) == 0:
			muted(app, tr("kanban.detail.eventsNone"))
		default:
			mono := func(text string, color func() s.Color) ui.Element {
				return ui.Text(text).Style(s.FontSize(kit.Type(app).Meta), s.Font(theme.MonoFont), s.SingleLine(true), s.TextColor(color))
			}
			ink := func() s.Color { return app.Palette.Get().Ink }
			dim := func() s.Color { return app.Palette.Get().Muted }
			for _, e := range events {
				ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
					mono(kit.Age(float64(nowMillis())-e.At), dim).Style(s.Width(38))
					mono(e.Kind, ink)
					if e.Tail != "" {
						mono(e.Tail, dim).Style(s.Grow(1), s.MinWidth(0))
					}
				})
			}
		}
	})
}
