package workspace

import (
	"fmt"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/archiveflow"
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
				busy.Set(true)
				kit.Go(app, 2*time.Minute, "task.ensureWorktree", map[string]any{"taskId": id}, func(_ any, err error) {
					busy.Set(false)
					if err != nil {
						kit.ToastError(m.ctx, err)
					}
				})
			}})
		}, func() {})
		kit.Button(app, kit.ButtonProps{Key: "workspace-archive", Tone: kit.Primary, Label: func() string {
			if gone() {
				return i18n.T("workspace.archive")
			}
			return i18n.T("workspace.unarchive")
		}, OnClick: func() { archiveflow.Open(app, id) }})
	})
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.DynamicOn(func() string { tab, _ := EngineTab(app, r, id); return tab }, func(tab string) {
			if tab != "" && m.hooks.ChatView != nil {
				m.hooks.ChatView(app, r, id, tab, func() bool { return app.Selected.Peek() == id }, func() {})
			}
		})
	})
}
