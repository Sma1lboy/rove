package files

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"time"
	"unicode/utf16"

	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/editor"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

const (
	saveAfterMs     = 800
	saveLongAfterMs = 3000
	saveLongChars   = 4 * 1024 * 1024
	saveRetryMs     = 5000
	savePartUnits   = 1024 * 1024
)

type fileDraft struct {
	text     string
	rev      string
	held     bool
	kept     string
	encoding string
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
		m.dropFileDraft(m.fileDraftKey(s, c))
		return
	}
	d := &fileDraft{text: c.editor.Buffer.String(), rev: c.rev, held: c.held, encoding: c.encoding}
	if c.conflict != nil {
		d.kept = c.conflict.kept
	}
	m.fileDrafts[m.fileDraftKey(s, c)] = d
	m.writeDrafts()
}

func (m *Model) stopSaveTimer(c *fileContent) {
	if c.editTimer != nil {
		c.editTimer()
		c.editTimer = nil
	}
}

func savePending(c *fileContent) bool {
	return c.editor != nil && c.editor.Buffer.Modified() && c.conflict == nil && !c.held
}

func (m *Model) scheduleSave(s *session, c *fileContent) {
	m.stopSaveTimer(c)
	if m.ctx == nil || s.id != m.taskID || s.content != c || !savePending(c) {
		return
	}
	delay := saveAfterMs * time.Millisecond
	if len(c.editor.Buffer.String()) > saveLongChars {
		delay = saveLongAfterMs * time.Millisecond
	}
	c.editTimer = m.ctx.After(delay, func() {
		c.editTimer = nil
		if s.content == c && savePending(c) {
			m.saveContent(s, c)
		}
	})
}

// flush saves what is typed before its editor goes away; what cannot be
// saved stays a draft for the next open.
func (m *Model) flush(s *session, c *fileContent) {
	if c == nil || c.editor == nil {
		return
	}
	m.stopSaveTimer(c)
	m.stopDraftTimer(c)
	if !c.editor.Buffer.Modified() {
		return
	}
	m.keepFileDraft(s, c)
	if c.conflict != nil || c.held {
		m.toastLeft(s, c)
		return
	}
	m.saveContent(s, c)
}

func (m *Model) toastLeft(s *session, c *fileContent) {
	ctx := m.ctx
	if ctx == nil {
		ctx = m.lastCtx
	}
	if ctx == nil {
		return
	}
	name := c.path[strings.LastIndexByte(c.path, '/')+1:]
	ctx.AddToast(ui.Toast{ID: "files-left:" + m.fileDraftKey(s, c), Type: "error", Title: fmt.Sprintf(i18n.Peek("files.edLeft"), name)})
}

func (m *Model) release(s *session, c *fileContent) {
	if c == nil {
		return
	}
	m.flush(s, c)
	m.keepPlace(s, c)
	m.releaseMedia(c)
}

func (m *Model) releaseMedia(c *fileContent) {
	if c.video != nil {
		c.video.Close()
		c.video = nil
	}
	if c.web != nil {
		m.views.Destroy(c.web)
		c.web = nil
	}
	if c.webDir != "" {
		_ = os.RemoveAll(c.webDir)
		c.webDir = ""
	}
}

// leave is release for a session that stops being shown but keeps its file
// open: media is dropped and read again on return.
func (m *Model) leave(s *session) {
	if s == nil || s.content == nil {
		return
	}
	c := s.content
	m.flush(s, c)
	if c.kind == contentVideo || c.kind == contentPDF || c.kind == contentAudio {
		m.releaseMedia(c)
		c.ready, c.busy, c.loading = false, false, true
		c.seq++
		m.bump(s)
	}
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
	base, encoding := c.rev, c.encoding
	id, p := s.id, c.path
	c.saving = true
	c.saveErr = ""
	c.epoch++
	m.bump(s)
	var reply textWriteReply
	var disk *fileTextFile
	m.async(func() error {
		if err := m.saveText(id, p, text, base, encoding, &reply); err != nil {
			return err
		}
		if len(reply.Conflict) == 0 || string(reply.Conflict) == "null" {
			return nil
		}
		var d fileTextFile
		if json.Unmarshal(reply.Conflict, &d) == nil {
			disk = &d
		}
		if encoding != "" || (disk != nil && disk.ReadOnly != "") {
			var again fileTextReply
			if err := m.do("files.text", map[string]any{"taskId": id, "path": p, "encoding": orUTF8(encoding)}, &again); err != nil {
				return err
			}
			var f fileTextFile
			if json.Unmarshal(again.File, &f) == nil {
				disk = &f
			}
		}
		return nil
	}, func(err error) {
		m.finishSave(s, c, saveResult{text: text, base: base, snap: snap, reply: reply, disk: disk, err: err})
	})
}

type saveResult struct {
	text, base string
	snap       editor.Snapshot
	reply      textWriteReply
	disk       *fileTextFile
	err        error
}

func orUTF8(encoding string) string {
	if encoding == "" {
		return "utf-8"
	}
	return encoding
}

func (m *Model) finishSave(s *session, c *fileContent, r saveResult) {
	c.saving = false
	c.epoch++
	current := s.content == c
	visible := current && m.panel == panelFiles && s.id == m.taskID
	var newer *fileContent
	if n := s.content; !current && n != nil && n.path == c.path {
		newer = n
	}
	conflicted := len(r.reply.Conflict) > 0 && string(r.reply.Conflict) != "null"
	if r.err == nil && conflicted && r.disk != nil && r.reply.Kept == "" && r.disk.ReadOnly == "" && r.disk.Text == r.text {
		conflicted = false
		r.reply.Rev = r.disk.Rev
	}
	switch {
	case r.err != nil:
		refused := kit.ErrorCode(r.err) == "NOT_IN_ENCODING"
		c.saveErr = kit.ErrorText(r.err)
		if refused {
			_, chars, _ := strings.Cut(c.saveErr, " has no ")
			c.saveErr = fmt.Sprintf(i18n.Peek("files.notInEncoding"), encodingName(orUTF8(c.encoding)), chars)
		}
		if newer == nil {
			m.keepFileDraft(s, c)
		}
		if !visible {
			m.toastLeft(s, c)
		} else if !refused || c.editor.Buffer.String() != r.text {
			m.retrySave(s, c)
		}
	case conflicted:
		c.conflict = &saveConflict{disk: r.disk, kept: r.reply.Kept}
		c.saveErr = ""
		if newer == nil {
			m.keepFileDraft(s, c)
		}
		if !visible {
			m.toastLeft(s, c)
		}
	default:
		c.rev = r.reply.Rev
		c.locked = r.reply.Locked
		c.text = r.text
		c.editor.Buffer.MarkSavedAt(r.snap)
		c.dirty = c.editor.Buffer.Modified()
		c.held = false
		c.saveErr = ""
		c.diffSig = ""
		c.diffSeq++
		c.diffBaseLoaded = false
		if newer != nil {
			m.adoptSaved(s, newer, r)
		} else if c.dirty {
			m.keepFileDraft(s, c)
			if visible {
				m.scheduleSave(s, c)
			} else {
				m.saveContent(s, c)
			}
		} else {
			m.dropFileDraft(m.fileDraftKey(s, c))
		}
		if current {
			m.loadDiffBase(s, c)
		}
	}
	m.bump(s)
}

func (m *Model) adoptSaved(s *session, c *fileContent, r saveResult) {
	if d := m.fileDrafts[m.fileDraftKey(s, c)]; d != nil && d.rev == r.base {
		if d.text == r.text {
			m.dropFileDraft(m.fileDraftKey(s, c))
		} else {
			d.rev = r.reply.Rev
			m.writeDrafts()
		}
	}
	if !c.ready || c.editor == nil || c.rev != r.base {
		return
	}
	c.rev, c.text = r.reply.Rev, r.text
	if c.editor.Buffer.String() == r.text {
		c.editor.Buffer.MarkSavedAt(c.editor.Buffer.Snapshot())
		c.dirty = false
		m.stopSaveTimer(c)
	}
}

func (m *Model) retrySave(s *session, c *fileContent) {
	if m.ctx == nil || s.content != c || s.id != m.taskID {
		return
	}
	m.stopSaveTimer(c)
	c.editTimer = m.ctx.After(saveRetryMs*time.Millisecond, func() {
		c.editTimer = nil
		if s.content == c && savePending(c) {
			m.saveContent(s, c)
		}
	})
}

func partEnd(text string, from int) (end, units int) {
	for i, r := range text[from:] {
		w := utf16.RuneLen(r)
		if w < 0 {
			w = 1
		}
		if units+w > savePartUnits {
			return from + i, units
		}
		units += w
	}
	return len(text), units
}

func (m *Model) saveText(taskID, path, text, base, encoding string, out *textWriteReply) error {
	how := func(body string) map[string]any {
		args := map[string]any{"taskId": taskID, "path": path, "text": body}
		if base != "" {
			args["base"] = base
		}
		if encoding != "" {
			args["encoding"] = encoding
		}
		return args
	}
	from, offset := 0, 0
	staged := ""
	for {
		end, units := partEnd(text, from)
		if end == len(text) {
			break
		}
		args := how(text[from:end])
		args["more"] = true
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
			return m.do("files.save", how(text), out)
		}
		staged = stage.Staged
		from, offset = end, offset+units
	}
	args := how(text[from:])
	if staged != "" {
		args["staged"] = staged
		args["offset"] = offset
	}
	return m.do("files.save", args, out)
}
