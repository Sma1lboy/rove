package workspace

import (
	"fmt"
	"maps"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func worktreeGone(row bridge.TaskRow) bool { return row.WorktreeRemoved && row.Machine == nil }

func restingRow(row bridge.TaskRow) bool { return row.Archived || worktreeGone(row) }

// restingPane is an archived session, or one whose worktree was removed: what
// happened, how to get it back, and the conversation with its composer.
func (m *Model) restingPane(app *state.App, r *feature.Registry, ts *taskState) {
	id := ts.taskID
	row := func() bridge.TaskRow { t, _ := app.Row(id); return t }
	gone := func() bool { t := row(); return !t.Archived && worktreeGone(t) }
	busy := ui.NewSignal(false)
	ask := &archiveAsk{open: ui.NewSignal(false)}
	ask.show(app)
	ui.Row().Style(s.Width(s.Fill), s.NoShrink(true), s.Gap(12), s.Align(s.Center), s.Wrap(true), s.Padding(0, 12, 8, 12)).Children(func() {
		ui.Text(func() string {
			if gone() {
				return fmt.Sprintf(i18n.T("workspace.worktreeGone"), row().Branch)
			}
			return i18n.T("workspace.archived")
		}).Style(s.FontSize(kit.Type(app).Meta), s.MinWidth(0), s.TextColor(func() s.Color {
			if gone() {
				return app.Palette.Get().Muted
			}
			return app.Palette.Get().Warning
		}))
		ui.Box().Style(s.Grow(1))
		ui.Show(gone, func() {
			kit.Button(app, kit.ButtonProps{Key: "workspace-reopen", Label: func() string { return i18n.T("workspace.reopenWorktree") }, Disabled: busy.Get, OnClick: func() {
				m.restingSend(busy, 2*time.Minute, "task.ensureWorktree", map[string]any{"taskId": id}, nil)
			}})
		}, func() {})
		kit.Button(app, kit.ButtonProps{Key: "workspace-archive", Tone: kit.Primary, Disabled: busy.Get, Label: func() string {
			if gone() {
				return i18n.T("workspace.archive")
			}
			return i18n.T("workspace.unarchive")
		}, OnClick: func() {
			if t := row(); t.Archived {
				m.restingSend(busy, 30*time.Second, "task.archive", map[string]any{"taskId": id, "archived": false}, func(err error) {
					m.restingDone(err, "workspace.restored", "workspace.restoreFailed", t.Name())
				})
			} else {
				m.archiveGone(ask, busy, t)
			}
		}})
	})
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.DynamicOn(func() string { tab, _ := EngineTab(app, r, id); return tab }, func(tab string) {
			if tab != "" && m.hooks.ChatView != nil {
				m.hooks.ChatView(app, r, id, tab, func() bool { return app.Selected.Peek() == id }, func() {})
			}
		})
	})
}

func (m *Model) restingSend(busy *ui.Signal[bool], timeout time.Duration, op string, args map[string]any, done func(error)) {
	if busy.Peek() {
		return
	}
	busy.Set(true)
	kit.Go(m.app, timeout, op, args, func(_ any, err error) {
		busy.Set(false)
		if done != nil {
			done(err)
		} else if err != nil {
			kit.ToastError(m.ctx, err)
		}
	})
}

func (m *Model) restingDone(err error, done, failed, title string) {
	if err != nil {
		kit.Toast(m.ctx, "error", fmt.Sprintf(i18n.Peek(failed), kit.ErrorText(err)))
		return
	}
	kit.Toast(m.ctx, "success", fmt.Sprintf(i18n.Peek(done), title))
}

// archiveAsk is the question standing between Archive and the request.
type archiveAsk struct {
	open             *ui.Signal[bool]
	title, body      string
	action, alt      string
	danger           bool
	confirm, altDoes func()
}

func (a *archiveAsk) show(app *state.App) {
	ui.DynamicOn(func() bool { return a.open.Get() }, func(open bool) {
		if !open {
			return
		}
		kit.Confirm(app, kit.ConfirmProps{
			Key: "workspace-archive-confirm", Open: a.open, Danger: a.danger,
			Title: func() string { return a.title }, Body: func() string { return a.body },
			Action: func() string { return a.action }, OnConfirm: func() { a.confirm() },
			Alt: func() string { return a.alt }, OnAlt: func() { a.altDoes() },
		})
	})
}

type preflight struct {
	Tasks []struct {
		TaskID  string `json:"taskId"`
		Lost    bool   `json:"lost"`
		Blocked string `json:"blocked"`
	} `json:"tasks"`
}

// archiveGone asks first whenever archiving takes more than a resting session
// with it: child sessions, a conversation that cannot be picked up, work that
// could not be checked, or work the daemon refuses to stop.
func (m *Model) archiveGone(ask *archiveAsk, busy *ui.Signal[bool], row bridge.TaskRow) {
	if busy.Peek() {
		return
	}
	var children []string
	ids := []string{row.ID}
	for _, t := range m.app.Tasks.Peek() {
		if t.ParentTaskID == row.ID {
			children = append(children, t.Name())
			ids = append(ids, t.ID)
		}
	}
	put := func(next archiveAsk) {
		next.open = ask.open
		*ask = next
		ask.open.Set(true)
	}
	var send func(extra map[string]any)
	send = func(extra map[string]any) {
		args := map[string]any{"taskId": row.ID, "archived": true}
		maps.Copy(args, extra)
		m.restingSend(busy, 30*time.Second, "task.archive", args, func(err error) {
			if extra["force"] == nil && kit.ErrorCode(err) == "TASK_BUSY" {
				forced := maps.Clone(args)
				forced["force"] = true
				put(archiveAsk{title: i18n.Peek("workspace.busyTitle"), body: fmt.Sprintf(i18n.Peek("workspace.busyBody"), row.Name()),
					action: i18n.Peek("workspace.busyConfirm"), danger: true, confirm: func() { send(forced) }})
				return
			}
			m.restingDone(err, "workspace.archivedDone", "workspace.archiveFailed", row.Name())
		})
	}
	busy.Set(true)
	kit.Go(m.app, 15*time.Second, "task.archivePreflight", map[string]any{"taskIds": ids}, func(out preflight, err error) {
		busy.Set(false)
		lost, unknown := false, err != nil
		for _, t := range out.Tasks {
			lost = lost || t.Lost
			unknown = unknown || t.Blocked == "unknown"
		}
		var notes []string
		if lost {
			notes = append(notes, i18n.Peek("workspace.archiveLost"))
		}
		if unknown {
			notes = append(notes, i18n.Peek("workspace.archiveUnread"))
		}
		switch {
		case len(children) > 0:
			body := append([]string{i18n.Peek("workspace.childrenBody"), strings.Join(children, "\n")}, notes...)
			put(archiveAsk{
				title:  fmt.Sprintf(i18n.Peek("workspace.childrenTitle"), row.Name(), len(children)),
				body:   strings.Join(body, "\n\n"),
				action: i18n.Peek("workspace.childrenPromote"), confirm: func() { send(map[string]any{"promote": true}) },
				alt: fmt.Sprintf(i18n.Peek("workspace.archiveAll"), len(ids)), altDoes: func() { send(nil) },
			})
		case len(notes) > 0:
			put(archiveAsk{title: i18n.Peek("workspace.archiveAsk"), body: strings.Join(append([]string{row.Name()}, notes...), "\n\n"),
				action: i18n.Peek("workspace.archive"), danger: true, confirm: func() { send(nil) }})
		default:
			send(nil)
		}
	})
}
