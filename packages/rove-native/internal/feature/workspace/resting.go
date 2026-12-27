package workspace

import (
	"fmt"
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
				m.archiveGone(busy, t)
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

// archiveGone asks first whenever archiving takes more than a resting session
// with it: child sessions, a conversation that cannot be picked up, or work the
// daemon refuses to stop.
func (m *Model) archiveGone(busy *ui.Signal[bool], row bridge.TaskRow) {
	var children []string
	ids := []string{row.ID}
	for _, t := range m.app.Tasks.Peek() {
		if t.ParentTaskID == row.ID {
			children = append(children, t.Name())
			ids = append(ids, t.ID)
		}
	}
	var send func(force bool)
	send = func(force bool) {
		args := map[string]any{"taskId": row.ID, "archived": true}
		if force {
			args["force"] = true
		}
		m.restingSend(busy, 30*time.Second, "task.archive", args, func(err error) {
			if !force && kit.ErrorCode(err) == "TASK_BUSY" {
				m.askConfirm(i18n.Peek("workspace.busyTitle"), fmt.Sprintf(i18n.Peek("workspace.busyBody"), row.Name()), i18n.Peek("workspace.busyConfirm"), func() { send(true) })
				return
			}
			m.restingDone(err, "workspace.archivedDone", "workspace.archiveFailed", row.Name())
		})
	}
	if len(children) > 0 {
		m.askConfirm(fmt.Sprintf(i18n.Peek("workspace.childrenTitle"), row.Name(), len(children)),
			i18n.Peek("workspace.archiveAlong")+"\n"+strings.Join(children, "\n"),
			fmt.Sprintf(i18n.Peek("workspace.archiveAll"), len(ids)), func() { send(false) })
		return
	}
	if busy.Peek() {
		return
	}
	busy.Set(true)
	var out struct {
		Tasks []struct {
			Lost    bool   `json:"lost"`
			Blocked string `json:"blocked"`
		} `json:"tasks"`
	}
	go func() {
		err := kit.Call(m.app, 15*time.Second, "task.archivePreflight", map[string]any{"taskIds": ids}, &out)
		m.app.Post(func() {
			busy.Set(false)
			for _, t := range out.Tasks {
				if err == nil && t.Lost {
					m.askConfirm(i18n.Peek("workspace.archiveAsk"), row.Name()+"\n\n"+i18n.Peek("workspace.archiveLost"), i18n.Peek("workspace.archive"), func() { send(false) })
					return
				}
			}
			send(false)
		})
	}()
}
