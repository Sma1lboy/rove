package files

import (
	"strings"

	"rove-native/internal/editorui"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func compareShell(app *state.App, c *fileContent) *editorui.Shell {
	if c.compare == nil {
		c.compare = editorui.NewShell(app, nil, c.path[strings.LastIndexByte(c.path, '/')+1:])
	}
	return c.compare
}

func (c *fileContent) openCompare() {
	if c.compare == nil || c.editor == nil || c.conflict == nil || c.conflict.disk == nil {
		return
	}
	c.compare.CompareDisk.Set(c.conflict.disk.Text)
	c.compare.CompareMine.Set(c.editor.Buffer.String())
	c.compare.CompareOpen.Set(true)
}

func (m *Model) reloadWithUndo(s *session, c *fileContent) {
	if c.conflict == nil {
		return
	}
	var undo func()
	if c.editor != nil {
		mine, base, rev, kind, hint := c.editor.Buffer.String(), c.text, c.rev, c.kind, c.hint
		disk, kept, encoding := c.conflict.disk, c.conflict.kept, c.encoding
		undo = func() {
			if s.content != c {
				if cur := s.content; cur != nil && cur.path == c.path {
					m.release(s, cur)
					s.content, s.opened = nil, ""
				}
				m.fileDrafts[m.fileDraftKey(s, c)] = &fileDraft{text: mine, rev: rev, kept: kept, encoding: encoding}
				m.writeDrafts()
				m.openFile(s, c.path)
				return
			}
			if c.kind != contentHint {
				disk = &fileTextFile{Text: c.text, Rev: c.rev}
			}
			c.kind, c.hint = kind, hint
			m.applyBuffer(c, func() {
				c.editor.Buffer.Reset(base)
				c.editor.Buffer.Set(mine)
			})
			c.text, c.rev, c.mode = base, rev, modeEdit
			c.held, c.dirty, c.saveErr = false, true, ""
			c.conflict = &saveConflict{disk: disk, kept: kept}
			c.editor.ReadOnly = false
			c.editor.Refresh()
			m.keepFileDraft(s, c)
			m.bump(s)
		}
	}
	m.conflictReload(s, c)
	ctx := m.ctx
	if ctx == nil {
		ctx = m.lastCtx
	}
	if undo != nil && ctx != nil {
		kit.ToastAction(ctx, "", i18n.Peek("editor.reloaded"), i18n.Peek("editor.undo"), undo)
	}
}
