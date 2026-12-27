package files

import (
	"fmt"
	"strings"

	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/editor"

	"rove-native/internal/i18n"
)

const (
	modePreview = iota
	modeSource
	modeEdit
)

func (m *Model) applyBuffer(c *fileContent, fn func()) {
	c.applying = true
	fn()
	c.applying = false
}

func (m *Model) wireEditor(s *session, c *fileContent) {
	if c.wired || c.editor == nil {
		return
	}
	c.wired = true
	c.editOff = c.editor.Buffer.OnEdit(func(_, _ editor.Snapshot, _ []editor.Change) {
		m.onContentEdit(s, c)
	})
}

func (m *Model) onContentEdit(s *session, c *fileContent) {
	if c.applying || c.editor == nil {
		return
	}
	c.dirty = true
	if c.held {
		c.held = false
	}
	c.saveErr = ""
	m.queueDraft(s, c)
	m.scheduleSave(s, c)
	m.bump(s)
}

func (m *Model) setContentMode(s *session, c *fileContent, mode int) {
	if c == nil || c.mode == mode {
		return
	}
	if c.mode == modeEdit {
		m.flush(s, c)
	}
	prevMode := c.mode
	c.mode = mode
	if c.editor != nil {
		clean := !c.editor.Buffer.Modified() && c.conflict == nil
		if mode == modeEdit && prevMode != modeEdit && clean && c.editor.Buffer.String() != c.text {
			m.applyBuffer(c, func() { c.editor.Buffer.Reset(c.text) })
		}
		if mode != modeEdit && prevMode == modeEdit && clean && !c.held {
			m.applyBuffer(c, func() { c.editor.Buffer.Reset(displayViewText(c.text, mode)) })
		}
		c.editor.ReadOnly = mode != modeEdit
		c.editor.Refresh()
	}
	if mode == modeEdit && c.editor != nil && c.editor.Buffer.Modified() {
		m.scheduleSave(s, c)
	}
	m.bump(s)
}

func (m *Model) conflictOverwrite(s *session, c *fileContent) {
	if c.conflict == nil || c.editor == nil {
		return
	}
	if c.conflict.disk != nil {
		c.rev = c.conflict.disk.Rev
	} else {
		c.rev = ""
	}
	c.conflict = nil
	c.held = false
	c.saveErr = ""
	c.dirty = true
	m.saveContent(s, c)
	m.bump(s)
}

func (m *Model) conflictKeep(s *session, c *fileContent) {
	if c.conflict == nil || c.conflict.disk == nil || c.conflict.disk.ReadOnly != "" {
		return
	}
	c.rev = c.conflict.disk.Rev
	c.text = c.conflict.disk.Text
	c.conflict = nil
	c.held = true
	c.dirty = true
	m.keepFileDraft(s, c)
	m.bump(s)
}

func (m *Model) conflictReload(s *session, c *fileContent) {
	if c.conflict == nil {
		return
	}
	disk := c.conflict.disk
	c.conflict = nil
	c.held = false
	c.saveErr = ""
	m.stopSaveTimer(c)
	m.dropFileDraft(m.fileDraftKey(s, c))
	if disk == nil || disk.ReadOnly != "" {
		if c.editor != nil {
			c.editor.ReadOnly = true
		}
		c.kind = contentHint
		switch {
		case disk == nil:
			c.hint = hintGone
		case disk.ReadOnly == "too-large":
			c.hint = hintTooLarge
		case disk.ReadOnly == "encoding":
			c.hint = hintEncoding
		default:
			c.hint = hintBinary
		}
		c.dirty = false
		c.ready = true
		m.bump(s)
		return
	}
	m.applyBuffer(c, func() {
		if c.editor != nil {
			c.editor.Buffer.Reset(disk.Text)
		}
	})
	c.text = disk.Text
	c.rev = disk.Rev
	c.dirty = false
	c.locked = false
	if c.editor != nil {
		c.editor.ReadOnly = c.mode != modeEdit
		c.editor.Refresh()
	}
	m.bump(s)
}

func (m *Model) adoptText(s *session, c *fileContent, text, rev string, fresh bool, oldText, oldRev string) {
	if c.editor == nil {
		c.editor = m.newCodeState(c.path, displayViewText(text, c.mode), c.path)
		m.wireEditor(s, c)
		c.editor.ContextMenu = func(menu *ui.Menu) { m.quoteMenu(menu, s, c) }
	}
	if l := editor.LanguageFor(c.path); l != nil {
		c.editor.Buffer.SetLanguage(l)
	}
	c.editor.Theme = m.edTheme
	c.editable = !m.sshRepo(s.id)
	key := m.fileDraftKey(s, c)
	d := m.fileDrafts[key]
	if !c.editable {
		d = nil
	}
	editing := c.editor.Buffer.Modified() || c.held || c.conflict != nil || d != nil
	if !fresh && editing && (rev != oldRev || text != oldText) {
		c.text, c.rev = oldText, oldRev
		kept := ""
		if c.conflict != nil {
			kept = c.conflict.kept
		}
		if kept == "" && text == c.editor.Buffer.String() {
			c.editor.Buffer.MarkSavedAt(c.editor.Buffer.Snapshot())
			c.text, c.rev = text, rev
			c.dirty, c.held, c.conflict, c.saveErr = false, false, nil, ""
			m.dropFileDraft(key)
		} else {
			c.conflict = &saveConflict{disk: &fileTextFile{Text: text, Rev: rev}, kept: kept}
			c.saveErr = ""
			m.keepFileDraft(s, c)
			return
		}
	} else if d != nil && d.text != text {
		m.applyBuffer(c, func() {
			c.editor.Buffer.Reset(text)
			c.editor.Buffer.Set(d.text)
		})
		c.text = text
		c.rev = rev
		c.dirty = true
		c.held = d.held
		c.conflict = nil
		if d.rev != rev {
			c.rev = d.rev
			c.conflict = &saveConflict{disk: &fileTextFile{Text: text, Rev: rev}, kept: d.kept}
		}
		c.mode = modeEdit
	} else {
		want := displayViewText(text, c.mode)
		if c.mode == modeEdit || c.held || c.conflict != nil || d != nil {
			want = text
		}
		if c.editor.Buffer.String() != want {
			m.applyBuffer(c, func() { c.editor.Buffer.Reset(want) })
		}
		m.dropFileDraft(key)
		c.dirty, c.held, c.conflict, c.saveErr, c.locked = false, false, nil, "", false
		c.text, c.rev = text, rev
	}
	c.editor.ReadOnly = c.mode != modeEdit
	c.editor.Refresh()
}

func contentModeOptions(c *fileContent) []int {
	if c == nil || !c.ready {
		return nil
	}
	if c.preview != nil && c.kind != contentMarkdown {
		out := []int{modePreview}
		if c.kind == contentText {
			out = append(out, modeSource)
			if c.editable {
				out = append(out, modeEdit)
			}
		}
		return out
	}
	switch c.kind {
	case contentMarkdown:
		out := []int{modePreview, modeSource}
		if c.editable {
			out = append(out, modeEdit)
		}
		return out
	case contentText:
		out := []int{modeSource}
		if c.editable {
			out = append(out, modeEdit)
		}
		return out
	}
	return nil
}

func contentModeKey(c *fileContent, mode int) string {
	if c.kind == contentMarkdown {
		switch mode {
		case modePreview:
			return "files.modePreview"
		case modeSource:
			return "files.modeSource"
		}
	} else if mode == modePreview {
		return "files.modePreview"
	} else if mode == modeSource {
		if c.preview != nil {
			return "files.modeSource"
		}
		return "files.modeRead"
	}
	return "files.modeEdit"
}

const (
	toneNone = iota
	toneHeld
	toneError
)

func saveNoteFor(c *fileContent) (string, int) {
	if c.saveErr != "" {
		if c.conflict != nil {
			return fmt.Sprintf(i18n.T("files.edNotSaved"), c.saveErr), toneError
		}
		return fmt.Sprintf(i18n.T("files.edFailed"), c.saveErr), toneError
	}
	if c.conflict != nil {
		return "", toneNone
	}
	if c.held {
		return i18n.T("files.edHeld"), toneHeld
	}
	if c.saving || c.dirty || (c.editor != nil && c.editor.Buffer.Modified()) {
		return i18n.T("files.edSaving"), toneNone
	}
	if c.locked {
		name := c.path
		if i := strings.LastIndexByte(name, '/'); i >= 0 {
			name = name[i+1:]
		}
		return fmt.Sprintf(i18n.T("files.edLocked"), name), toneNone
	}
	return i18n.T("files.edSaved"), toneNone
}
