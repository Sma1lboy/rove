package files

import (
	"errors"
	"fmt"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func goneMessage(err error) string {
	var ae *bridge.APIError
	if errors.As(err, &ae) && ae.Code == "WORKTREE_GONE" {
		return errorText(err)
	}
	return ""
}

func (m *Model) folderGone(sess *session) bool {
	t, ok := m.taskRow(sess.id)
	return sess.filesGone != "" && ok && t.OwnsBranch != nil && *t.OwnsBranch
}

func folderGoneView(app *state.App, m *Model, sess *session) {
	ui.Column().Style(s.Width(s.Fill), s.Align(s.Start)).Children(func() {
		errorRow(app, func() string { sess.rev.Get(); return sess.filesGone }, func() {}, "files-gone-error", 4, 7, 0, 30, false)
		hintRow(app, func() string {
			t, _ := m.taskRow(sess.id)
			return fmt.Sprintf(i18n.T("files.remakeHint"), t.Branch)
		})
		ui.Box().Style(s.Padding(4, 0, 8, 30)).Children(func() {
			neutralButton(app, func() string {
				sess.rev.Get()
				if sess.remaking {
					return i18n.T("files.remaking")
				}
				return i18n.T("files.remake")
			}, "files-remake", func() { m.remakeFolder(sess) }, false)
		})
	})
}

func (m *Model) remakeFolder(sess *session) {
	if sess.remaking {
		return
	}
	sess.remaking = true
	m.bump(sess)
	id := sess.id
	var out map[string]any
	m.async(func() error {
		return m.do("task.ensureWorktree", map[string]any{"taskId": id}, &out)
	}, func(err error) {
		sess.remaking = false
		toast := ui.Toast{Title: i18n.Peek("files.remade")}
		if err != nil {
			toast = ui.Toast{Title: errorText(err), Type: "error"}
		}
		if m.ctx != nil {
			m.ctx.AddToast(toast)
		}
		if err == nil {
			m.loadTree(sess, true)
		}
		m.bump(sess)
	})
}
