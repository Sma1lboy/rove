package files

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/egoist/mygo/ui/editor"

	"rove-native/internal/i18n"
)

const (
	modePreview = iota
	modeSource
	modeEdit
)

const (
	saveAfterMs     = 800
	saveLongAfterMs = 3000
	saveLongChars   = 4 * 1024 * 1024
	saveRetryMs     = 3000
	savePartRunes   = 1024 * 1024
)

type fileDraft struct {
	text string
	rev  string
}

type saveConflict struct {
	disk *fileTextFile
	kept string
}

type textWriteReply struct {
	Rev      string          `json:"rev"`
	Locked   bool            `json:"locked"`
	Conflict json.RawMessage `json:"conflict"`
	Kept     string          `json:"kept"`
}

func (m *Model) fileDraftKey(s *session, c *fileContent) string { return s.id + "\x00" + c.path }

func (m *Model) keepFileDraft(s *session, c *fileContent) {
	if c == nil || c.editor == nil {
		return
	}
	if !c.editor.Buffer.Modified() {
		delete(m.fileDrafts, m.fileDraftKey(s, c))
		return
	}
	m.fileDrafts[m.fileDraftKey(s, c)] = &fileDraft{text: c.editor.Buffer.String(), rev: c.rev}
}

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
	m.scheduleSave(s, c)
	m.bump(s)
}

func (m *Model) stopSaveTimer(c *fileContent) {
	if c.editTimer != nil {
		c.editTimer()
		c.editTimer = nil
	}
}

func (m *Model) scheduleSave(s *session, c *fileContent) {
	m.stopSaveTimer(c)
	if m.ctx == nil || s.id != m.taskID || s.content != c || c.mode != modeEdit {
		return
	}
	if c.conflict != nil || c.held || c.editor == nil || !c.editor.Buffer.Modified() {
		return
	}
	delay := saveAfterMs * time.Millisecond
	if len(c.editor.Buffer.String()) > saveLongChars {
		delay = saveLongAfterMs * time.Millisecond
	}
	c.editTimer = m.ctx.After(delay, func() {
		c.editTimer = nil
		if s.content == c && c.mode == modeEdit && c.editor != nil && c.editor.Buffer.Modified() {
			m.saveContent(s, c)
		}
	})
}

func (m *Model) saveContent(s *session, c *fileContent) {
	if c.saving || c.conflict != nil || c.editor == nil {
		return
	}
	if !c.editor.Buffer.Modified() && c.saveErr == "" {
		c.dirty = false
		return
	}
	m.stopSaveTimer(c)
	text := c.editor.Buffer.String()
	snap := c.editor.Buffer.Snapshot()
	base := c.rev
	seq := c.seq
	id, p := s.id, c.path
	c.saving = true
	c.saveErr = ""
	m.bump(s)
	var reply textWriteReply
	m.async(func() error {
		return m.saveText(id, p, text, base, &reply)
	}, func(err error) {
		c.saving = false
		if s.content != c || c.seq != seq || c.path != p {
			return
		}
		if err != nil {
			c.saveErr = errorText(err)
			m.keepFileDraft(s, c)
			m.bump(s)
			m.retrySave(s, c)
			return
		}
		if len(reply.Conflict) > 0 && string(reply.Conflict) != "null" {
			var disk fileTextFile
			if jsonErr := json.Unmarshal(reply.Conflict, &disk); jsonErr == nil {
				c.conflict = &saveConflict{disk: &disk, kept: reply.Kept}
			} else {
				c.conflict = &saveConflict{kept: reply.Kept}
			}
			c.saveErr = ""
			m.keepFileDraft(s, c)
			m.bump(s)
			return
		}
		c.rev = reply.Rev
		c.locked = reply.Locked
		c.text = text
		c.editor.Buffer.MarkSavedAt(snap)
		c.dirty = c.editor.Buffer.Modified()
		c.held = false
		c.saveErr = ""
		if c.dirty {
			m.keepFileDraft(s, c)
			m.scheduleSave(s, c)
		} else {
			delete(m.fileDrafts, m.fileDraftKey(s, c))
		}
		m.bump(s)
	})
}

// retrySave tries again a few seconds after a failed write, keeping the
// error and dirty text visible meanwhile.
func (m *Model) retrySave(s *session, c *fileContent) {
	if m.ctx == nil || s.content != c || s.id != m.taskID {
		return
	}
	m.stopSaveTimer(c)
	c.editTimer = m.ctx.After(saveRetryMs*time.Millisecond, func() {
		c.editTimer = nil
		if s.content == c && c.editor != nil && c.editor.Buffer.Modified() && c.conflict == nil {
			m.saveContent(s, c)
		}
	})
}

func (m *Model) saveText(taskID, path, text, base string, out *textWriteReply) error {
	runes := []rune(text)
	offset := 0
	staged := ""
	for len(runes)-offset > savePartRunes {
		args := map[string]any{
			"taskId": taskID, "path": path,
			"text": string(runes[offset : offset+savePartRunes]), "more": true,
		}
		if base != "" {
			args["base"] = base
		}
		if staged != "" {
			args["staged"] = staged
			args["offset"] = offset
		}
		var stage struct {
			Staged string `json:"staged"`
		}
		if err := m.do("files.save", args, &stage); err != nil {
			return err
		}
		if stage.Staged == "" {
			return m.do("files.save", map[string]any{"taskId": taskID, "path": path, "text": text}, out)
		}
		staged = stage.Staged
		offset += savePartRunes
	}
	args := map[string]any{"taskId": taskID, "path": path, "text": string(runes[offset:])}
	if base != "" {
		args["base"] = base
	}
	if staged != "" {
		args["staged"] = staged
		args["offset"] = offset
	}
	return m.do("files.save", args, out)
}

func (m *Model) setContentMode(s *session, c *fileContent, mode int) {
	if c == nil || c.mode == mode {
		return
	}
	if c.mode == modeEdit {
		m.keepFileDraft(s, c)
		m.stopSaveTimer(c)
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
	delete(m.fileDrafts, m.fileDraftKey(s, c))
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

// adoptText sets the editor text for a freshly read text or markdown file,
// restoring an unsaved draft or reporting that the disk changed under it.
func (m *Model) adoptText(s *session, c *fileContent, text, rev string, fresh bool, oldText, oldRev string) {
	if c.editor == nil {
		c.editor = m.newCodeState(c.path, displayViewText(text, c.mode), c.path)
		m.wireEditor(s, c)
	}
	if l := editor.LanguageFor(c.path); l != nil {
		c.editor.Buffer.SetLanguage(l)
	}
	c.editor.Theme = m.edTheme
	c.editable = true
	key := m.fileDraftKey(s, c)
	d := m.fileDrafts[key]
	editing := c.editor.Buffer.Modified() || c.held || c.conflict != nil || d != nil
	if !fresh && editing && (rev != oldRev || text != oldText) {
		c.text, c.rev = oldText, oldRev
		c.conflict = &saveConflict{disk: &fileTextFile{Text: text, Rev: rev}}
		c.saveErr = ""
		m.keepFileDraft(s, c)
		return
	}
	if d != nil && d.text != text {
		m.applyBuffer(c, func() {
			c.editor.Buffer.Reset(text)
			c.editor.Buffer.Set(d.text)
		})
		c.text = text
		c.rev = rev
		c.dirty = true
		c.conflict = nil
		if d.rev != rev {
			c.rev = d.rev
			c.conflict = &saveConflict{disk: &fileTextFile{Text: text, Rev: rev}}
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
		delete(m.fileDrafts, key)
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
