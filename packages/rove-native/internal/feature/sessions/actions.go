package sessions

import (
	"maps"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/archiveflow"
	"rove-native/internal/bridge"
	"rove-native/internal/feature/continuechat"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type actions struct {
	app        *state.App
	ctx        *ui.Context
	collapsed  *ui.Signal[map[string]bool]
	renameOpen *ui.Signal[bool]
	renameID   *ui.Signal[string]
	renameText *ui.Signal[string]
	renameErr  *ui.Signal[string]
	renameBusy *ui.Signal[bool]
}

func newActions(app *state.App, ctx *ui.Context, collapsed *ui.Signal[map[string]bool]) *actions {
	return &actions{
		app:        app,
		ctx:        ctx,
		collapsed:  collapsed,
		renameOpen: ui.NewSignal(false),
		renameID:   ui.NewSignal(""),
		renameText: ui.NewSignal(""),
		renameErr:  ui.NewSignal(""),
		renameBusy: ui.NewSignal(false),
	}
}

func (a *actions) request(op string, args map[string]any) {
	kit.Go(a.app, 10*time.Second, op, args, func(_ any, err error) {
		if err != nil {
			kit.ToastError(a.ctx, err)
		}
	})
}

func (a *actions) togglePin(id string, pinned bool) {
	a.request("task.pin", map[string]any{"taskId": id, "pinned": pinned})
}

func (a *actions) archive(id string) {
	archiveflow.Request(a.app, []string{id}, nil)
}

func (a *actions) openRename(id, title string) {
	a.renameID.Set(id)
	a.renameText.Set(title)
	a.renameErr.Set("")
	a.renameBusy.Set(false)
	a.renameOpen.Set(true)
}

func (a *actions) submitRename() {
	if a.renameBusy.Peek() {
		return
	}
	id := a.renameID.Peek()
	title := strings.TrimSpace(a.renameText.Peek())
	if title == "" {
		return
	}
	a.renameBusy.Set(true)
	a.renameErr.Set("")
	kit.Go(a.app, 10*time.Second, "task.rename", map[string]any{"taskId": id, "title": title}, func(_ any, err error) {
		a.renameBusy.Set(false)
		if err != nil {
			a.renameErr.Set(kit.ErrorText(err))
			return
		}
		a.renameOpen.Set(false)
	})
}

func canUnarchive(task bridge.TaskRow) bool {
	return !task.Deleting && (task.Machine == nil || !task.Machine.Stale)
}

func Unarchive(app *state.App, ctx *ui.Context, id string, done func()) {
	title := id
	if t, ok := app.PeekTask(id); ok {
		title = t.Name()
	}
	kit.Go(app, 30*time.Second, "task.archive", map[string]any{"taskId": id, "archived": false}, func(_ any, err error) {
		if done != nil {
			done()
		}
		if err != nil {
			kit.Toast(ctx, "error", strings.ReplaceAll(i18n.Peek("sessions.restoreFailed"), "{error}", kit.ErrorText(err)))
			return
		}
		kit.Toast(ctx, "", strings.ReplaceAll(i18n.Peek("sessions.restored"), "{title}", title))
	})
}

func setFold(collapsed *ui.Signal[map[string]bool], id string, folded bool) {
	collapsed.Update(func(m map[string]bool) map[string]bool {
		next := maps.Clone(m)
		if next == nil {
			next = map[string]bool{}
		}
		key := FoldKey(id)
		if folded {
			next[key] = true
		} else {
			delete(next, key)
		}
		return next
	})
}

func toggleFold(collapsed *ui.Signal[map[string]bool], id string) {
	setFold(collapsed, id, !collapsed.Peek()[FoldKey(id)])
}

func taskByID(app *state.App, id string) (bridge.TaskRow, bool) {
	return app.PeekTask(id)
}

func taskMenu(app *state.App, a *actions, it Item) func(m *ui.Menu) {
	return func(m *ui.Menu) {
		if it.ChildCount > 0 {
			if a.collapsed.Peek()[FoldKey(it.ID)] {
				m.Item(i18n.T("sessions.menuExpand")).OnClick(func() { setFold(a.collapsed, it.ID, false) })
			} else {
				m.Item(i18n.T("sessions.menuCollapse")).OnClick(func() { setFold(a.collapsed, it.ID, true) })
			}
			m.Separator()
		}
		task, ok := taskByID(app, it.ID)
		title := it.ID
		if ok {
			title = task.Name()
		}
		m.Item(i18n.T("sessions.menuRename")).OnClick(func() { a.openRename(it.ID, title) })
		if ok && canContinueFork(task) {
			m.Item(i18n.T("sessions.menuContinue")).OnClick(func() { continuechat.OpenFork(app, it.ID) })
		}
		if ok && canRunAgain(task) {
			m.Item(i18n.T("sessions.menuRunAgain")).OnClick(func() { continuechat.OpenRunAgain(app, it.ID) })
		}
		if ok && task.Pinned {
			m.Item(i18n.T("sessions.menuUnpin")).OnClick(func() { a.togglePin(it.ID, false) })
		} else {
			m.Item(i18n.T("sessions.menuPin")).OnClick(func() { a.togglePin(it.ID, true) })
		}
		m.Separator()
		if ok && task.Archived {
			m.Item(i18n.T("sessions.menuUnarchive")).Disabled(!canUnarchive(task)).
				OnClick(func() { Unarchive(app, a.ctx, it.ID, nil) })
			return
		}
		m.Item(i18n.T("sessions.menuArchive")).OnClick(func() { a.archive(it.ID) })
	}
}

func renameDialog(a *actions) {
	ui.Dialog(a.renameOpen, func(panel ui.Element) {
		panel.Label(func() string { return i18n.T("sessions.renameTitle") }).Style(
			s.Width(440), s.MaxWidth(s.Percent(100)), s.Padding(24), s.Gap(16), s.Radius(12),
			s.Background(func() s.Color { return a.app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return a.app.Palette.Get().Line }),
		)
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
			ui.Text(func() string { return i18n.T("sessions.renameTitle") }).Style(
				s.FontSize(16), s.FontWeight(s.Semibold), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return a.app.Palette.Get().Ink }),
			)
			kit.CloseButton(a.app, "rename-close", func() { a.renameOpen.Set(false) })
		})
		ui.Column().Style(s.Width(s.Fill), s.Gap(12)).Children(func() {
			input := ui.TextInput(a.renameText)
			input.MaxLength(200).
				ReadOnly(func() bool { return a.renameBusy.Get() }).
				OnChange(func() {
					if a.renameErr.Peek() != "" {
						a.renameErr.Set("")
					}
				}).
				OnSubmit(a.submitRename).
				Style(
					s.Width(s.Fill), s.Height(32), s.Padding(0, 12), s.Radius(8),
					s.BorderWidth(1), s.BorderColor(func() s.Color { return a.app.Palette.Get().Line }),
					s.Focused(s.BorderColor(s.Palette.Focus)),
					s.Background(func() s.Color { return a.app.Palette.Get().Inset }),
					s.FontSize(12), s.TextColor(func() s.Color { return a.app.Palette.Get().Ink }),
					s.PlaceholderColor(func() s.Color { return a.app.Palette.Get().Muted }),
				)
			input.Label(func() string { return i18n.T("sessions.renameTitle") }).Key("rename-input")
			input.Focus()
			ui.Show(func() bool { return a.renameErr.Get() != "" }, func() {
				ui.Text(func() string { return a.renameErr.Get() }).Role(ui.RoleAlert).Style(
					s.FontSize(12), s.Wrap(true),
					s.TextColor(func() s.Color {
						p := a.app.Palette.Get()
						return p.Error.Mix(p.Ink, 0.15)
					}),
				)
			}, func() {})
			ui.Row().Style(s.Width(s.Fill), s.Justify(s.End), s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Button(func() string { return i18n.T("sessions.cancel") }).Key("rename-cancel").
					OnClick(func() { a.renameOpen.Set(false) }).
					Style(
						s.Height(32), s.Padding(0, 16), s.Radius(8), s.FontSize(12), s.FontWeight(s.Medium),
						s.Background(func() s.Color { return a.app.Palette.Get().Inset }),
						s.TextColor(func() s.Color { return a.app.Palette.Get().Ink }),
						s.BorderWidth(1), s.BorderColor(func() s.Color { return a.app.Palette.Get().Line }),
						s.Hover(s.Background(s.Palette.SurfacePressed), s.BorderColor(s.Palette.BorderStrong)),
					)
				ui.Button(func() string { return i18n.T("sessions.save") }).Key("rename-save").
					Disabled(func() bool {
						return a.renameBusy.Get() || strings.TrimSpace(a.renameText.Get()) == ""
					}).
					OnClick(a.submitRename).
					Style(
						s.Height(32), s.Padding(0, 16), s.Radius(8), s.FontSize(12), s.FontWeight(s.Medium),
						s.Background(func() s.Color { return a.app.Palette.Get().Accent }),
						s.TextColor(func() s.Color { return a.app.Palette.Get().Paper }),
						s.BorderWidth(0),
						s.Hover(s.Background(s.Palette.AccentHover)),
					)
			})
		})
	})
}

func canContinueFork(task bridge.TaskRow) bool {
	if task.Archived || task.Deleting {
		return false
	}
	ownsBranch := task.OwnsBranch != nil && *task.OwnsBranch
	ownsCode := task.Kind == "task" || (task.WorkspaceOn != "" && ownsBranch)
	if !ownsCode || task.NoProject || task.NoWorktree {
		return false
	}
	if task.Machine != nil && task.Machine.Stale {
		return false
	}
	if task.WorkspaceOn != "" && !ownsBranch {
		return false
	}
	return true
}

func canRunAgain(task bridge.TaskRow) bool {
	if task.Archived || task.Deleting || !task.HasPrompt {
		return false
	}
	return !(task.Machine != nil && task.WorkspaceOn != "")
}
