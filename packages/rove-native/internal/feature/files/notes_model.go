package files

import (
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/editor"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
)

type notePick struct {
	path      string
	side      editor.DiffSide
	firstBuf  int
	lastBuf   int
	startLine int
	endLine   int
}

type noteDraft struct {
	id     string
	taskID string
	path   string
	start  int
	line   int
	body   *ui.Signal[string]
	noteID string
	from   string
	saving bool
	err    string
}

const composerAnnH = 148

func (m *Model) draftKey(taskID, id string) string { return taskID + "\x00" + id }

func (m *Model) draftsFor(taskID string) []*noteDraft {
	prefix := taskID + "\x00"
	out := make([]*noteDraft, 0, 2)
	for k, d := range m.noteDrafts {
		if strings.HasPrefix(k, prefix) {
			out = append(out, d)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].id < out[j].id })
	return out
}

func (m *Model) findDraft(s *session, id string) *noteDraft {
	return m.noteDrafts[m.draftKey(s.id, id)]
}

func (m *Model) newDraft(s *session, d *noteDraft) *noteDraft {
	m.draftSeq++
	d.id = fmt.Sprintf("d%06d", m.draftSeq)
	d.taskID = s.id
	if d.body == nil {
		d.body = ui.NewSignal("")
	}
	m.noteDrafts[m.draftKey(s.id, d.id)] = d
	return d
}

func (m *Model) dropDraft(s *session, id string) {
	delete(m.noteDrafts, m.draftKey(s.id, id))
}

func noteLabel(path string, start, line int) string {
	if start > 0 && start != line {
		return fmt.Sprintf("%s:%d-%d", path, start, line)
	}
	return fmt.Sprintf("%s:%d", path, line)
}

func draftLabel(d *noteDraft) string { return noteLabel(d.path, d.start, d.line) }

func noteLocation(n diffComment) string { return noteLabel(n.FilePath, n.StartLine, n.Line) }

func (m *Model) ensureNotes(s *session) {
	if s.notesBusy || s.notesLoaded {
		return
	}
	m.loadNotes(s)
}

func (m *Model) loadNotes(s *session) {
	if s.notesBusy {
		return
	}
	s.notesBusy = true
	id := s.id
	var reply reviewListReply
	m.async(func() error {
		return m.do("review.list", map[string]any{"taskId": id}, &reply)
	}, func(err error) {
		s.notesBusy = false
		if err != nil {
			s.notesErr = errorText(err)
			m.refreshAnnotations(s)
			m.bump(s)
			return
		}
		s.notesErr = ""
		s.notesLoaded = true
		if reply.Notes == nil {
			s.notes = nil
		} else {
			s.notes = reply.Notes
		}
		m.refreshAnnotations(s)
		m.bump(s)
	})
}

func (m *Model) pickLines(s *session, path string, r editor.DiffLineRange) {
	if r.Start >= r.End {
		s.pick = nil
		m.syncLineActions(s)
		return
	}
	b := s.doc.byPath[path]
	if b == nil {
		s.pick = nil
		m.syncLineActions(s)
		return
	}
	first, last, start, end, ok := b.pickRange(r)
	if !ok {
		s.pick = nil
		m.syncLineActions(s)
		return
	}
	s.pick = &notePick{path: path, side: r.Side, firstBuf: first, lastBuf: last, startLine: start, endLine: end}
	m.syncLineActions(s)
}

func (m *Model) syncLineActions(s *session) {
	for key, bs := range s.blockStates {
		path, _, _ := strings.Cut(key, "|")
		var acts []editor.DiffLineAction
		if s.pick != nil && s.pick.path == path {
			acts = []editor.DiffLineAction{{
				Side: s.pick.side,
				Line: s.pick.lastBuf,
				Key:  fmt.Sprintf("pick|%s|%d|%d", path, bs.layout, s.pick.lastBuf),
			}}
		}
		bs.st.LineActions = acts
		bs.st.Refresh()
	}
}

func (m *Model) gutterComment(s *session, path string, r editor.DiffLineRange) {
	b := s.doc.byPath[path]
	if b == nil {
		return
	}
	first, last, start, end, ok := b.pickRange(r)
	if !ok {
		return
	}
	m.openComposer(s, notePick{path: path, side: r.Side, firstBuf: first, lastBuf: last, startLine: start, endLine: end})
}

func (m *Model) commentPick(s *session) {
	if s.pick == nil {
		return
	}
	m.openComposer(s, *s.pick)
}

func (m *Model) openComposer(s *session, pick notePick) {
	for _, d := range m.draftsFor(s.id) {
		if d.noteID == "" && d.path == pick.path && d.line == pick.endLine {
			return
		}
	}
	start := pick.startLine
	if start == pick.endLine {
		start = 0
	}
	m.newDraft(s, &noteDraft{path: pick.path, start: start, line: pick.endLine})
	s.pick = nil
	m.syncLineActions(s)
	m.refreshAnnotations(s)
	m.bump(s)
}

func (m *Model) editNote(s *session, n diffComment) {
	for _, d := range m.draftsFor(s.id) {
		if d.noteID == n.ID {
			return
		}
	}
	start := n.StartLine
	if start == n.Line {
		start = 0
	}
	m.newDraft(s, &noteDraft{path: n.FilePath, start: start, line: n.Line, noteID: n.ID, from: n.Body, body: ui.NewSignal(n.Body)})
	m.refreshAnnotations(s)
	m.bump(s)
}

func addNoteArgs(taskID, path string, start, line int, body string) map[string]any {
	args := map[string]any{"taskId": taskID, "filePath": path, "line": line, "body": body}
	if start > 0 && start < line {
		args["startLine"] = start
	}
	return args
}

func (m *Model) submitDraft(s *session, id string) {
	d := m.findDraft(s, id)
	if d == nil || d.saving {
		return
	}
	body := strings.TrimSpace(d.body.Peek())
	if body == "" {
		return
	}
	d.saving = true
	d.err = ""
	m.bump(s)
	taskID, path, start, line := s.id, d.path, d.start, d.line
	noteID := d.noteID
	editing := false
	if noteID != "" {
		for _, n := range s.notes {
			if n.ID == noteID && n.SentAt == nil {
				editing = true
			}
		}
	}
	var saved diffComment
	replaced := ""
	m.async(func() error {
		if editing {
			var out reviewNoteReply
			err := m.do("review.edit", map[string]any{"taskId": taskID, "id": noteID, "body": body}, &out)
			var ae *bridge.APIError
			if errors.As(err, &ae) && ae.Code == "NOT_FOUND" {
				replaced = noteID
				err = m.do("review.add", addNoteArgs(taskID, path, start, line, body), &out)
			}
			saved = out.Note
			return err
		}
		var out reviewNoteReply
		err := m.do("review.add", addNoteArgs(taskID, path, start, line, body), &out)
		saved = out.Note
		return err
	}, func(err error) {
		d.saving = false
		if err != nil {
			d.err = errorText(err)
			m.bump(s)
			return
		}
		m.dropDraft(s, id)
		if replaced != "" {
			kept := s.notes[:0]
			for _, n := range s.notes {
				if n.ID != replaced {
					kept = append(kept, n)
				}
			}
			s.notes = kept
		}
		if saved.ID != "" {
			found := false
			for i := range s.notes {
				if s.notes[i].ID == saved.ID {
					s.notes[i] = saved
					found = true
				}
			}
			if !found {
				s.notes = append(s.notes, saved)
			}
		}
		m.refreshAnnotations(s)
		m.bump(s)
	})
}

// leaveDraft is Escape in the composer: an untouched new draft is dropped,
// anything typed stays in the tray as unfinished.
func (m *Model) leaveDraft(s *session, id string) {
	d := m.findDraft(s, id)
	if d == nil {
		return
	}
	body := strings.TrimSpace(d.body.Peek())
	if d.noteID == "" && (body == "" || body == strings.TrimSpace(d.from)) {
		m.dropDraft(s, id)
	}
	m.refreshAnnotations(s)
	m.bump(s)
}

func (m *Model) cancelDraft(s *session, id string) {
	m.dropDraft(s, id)
	m.refreshAnnotations(s)
	m.bump(s)
}

func (m *Model) dropNote(s *session, n diffComment) {
	m.dropNoteID(s, n.ID)
}

func (m *Model) dropNoteID(s *session, id string) {
	m.async(func() error {
		var out reviewRemoveReply
		return m.do("review.remove", map[string]any{"taskId": s.id, "id": id}, &out)
	}, func(err error) {
		if err != nil {
			s.notice, s.noticeErr = errorText(err), true
			m.bump(s)
			return
		}
		kept := make([]diffComment, 0, len(s.notes))
		for _, note := range s.notes {
			if note.ID != id {
				kept = append(kept, note)
			}
		}
		s.notes = kept
		m.refreshAnnotations(s)
		m.bump(s)
	})
}

func (m *Model) clearSent(s *session) {
	var ids []string
	for _, n := range s.notes {
		if n.SentAt != nil {
			ids = append(ids, n.ID)
		}
	}
	for _, id := range ids {
		m.dropNoteID(s, id)
	}
}

func sentNoticeText(n int) string {
	if n == 1 {
		return i18n.Peek("files.sentOne")
	}
	return fmt.Sprintf(i18n.Peek("files.sent"), n)
}

func (m *Model) sendNotes(s *session) {
	unsent := 0
	for _, n := range s.notes {
		if n.SentAt == nil {
			unsent++
		}
	}
	if unsent == 0 || s.sending {
		return
	}
	s.sending = true
	s.notice, s.noticeErr = "", false
	m.bump(s)
	id := s.id
	var reply reviewSendReply
	m.async(func() error {
		return m.do("review.send", map[string]any{"taskId": id}, &reply)
	}, func(err error) {
		s.sending = false
		if err != nil {
			s.notice, s.noticeErr = errorText(err), true
			m.bump(s)
			return
		}
		if !reply.Delivered {
			reason := reply.Reason
			if reason == "" {
				reason = i18n.Peek("files.notSentReason")
			}
			s.notice, s.noticeErr = fmt.Sprintf(i18n.Peek("files.notSent"), reason), true
			m.bump(s)
			return
		}
		s.notice, s.noticeErr = sentNoticeText(reply.Sent), false
		m.loadNotes(s)
		m.bump(s)
	})
}

func noteCardHeight(body string, layout editor.DiffLayout) float32 {
	cols := 44
	if layout == editor.DiffSplit {
		cols = 18
	}
	rows := (len([]rune(body)) + cols - 1) / cols
	if rows < 1 {
		rows = 1
	}
	return float32(42 + rows*17)
}

func (m *Model) annotateBlock(s *session, b *docBlock, st *editor.DiffState) {
	anns := make([]editor.DiffAnnotation, 0, 2)
	drafts := m.draftsFor(s.id)
	editing := map[string]bool{}
	for _, d := range drafts {
		if d.noteID != "" {
			editing[d.noteID] = true
		}
	}
	for _, n := range s.notes {
		if n.FilePath != b.path || editing[n.ID] {
			continue
		}
		side, buf, ok := b.anchor(n.Line)
		if !ok {
			continue
		}
		anns = append(anns, editor.DiffAnnotation{Side: side, Line: buf, Height: noteCardHeight(n.Body, st.Layout), Key: "note|" + n.ID})
	}
	for _, d := range drafts {
		if d.path != b.path {
			continue
		}
		side, buf, ok := b.anchor(d.line)
		if !ok {
			continue
		}
		anns = append(anns, editor.DiffAnnotation{Side: side, Line: buf, Height: composerAnnH, Key: "draft|" + d.id})
	}
	st.Annotations = anns
	st.Refresh()
}

func (m *Model) refreshAnnotations(s *session) {
	for key, bs := range s.blockStates {
		path, _, _ := strings.Cut(key, "|")
		b := s.doc.byPath[path]
		if b == nil {
			continue
		}
		m.annotateBlock(s, b, bs.st)
	}
}

func blockLineY(b *docBlock, side editor.DiffSide, want int) float32 {
	lines := strings.Split(strings.TrimSuffix(b.chunk, "\n"), "\n")
	inHunk := false
	oldIdx, newIdx, row, seps := 0, 0, 0, 0
	for _, raw := range lines {
		line := strings.TrimSuffix(raw, "\r")
		if !inHunk {
			if strings.HasPrefix(line, "@@") {
				inHunk = true
				seps++
			}
			continue
		}
		if strings.HasPrefix(line, "@@") {
			seps++
			continue
		}
		if line == "" || strings.HasPrefix(line, "\\") {
			continue
		}
		hit := func(idx int, s editor.DiffSide) bool { return s == side && idx == want }
		switch line[0] {
		case ' ':
			if hit(newIdx, editor.DiffNew) || hit(oldIdx, editor.DiffOld) {
				return float32(seps)*searchSepH + float32(row)*searchRowH
			}
			row++
			oldIdx++
			newIdx++
		case '+':
			if hit(newIdx, editor.DiffNew) {
				return float32(seps)*searchSepH + float32(row)*searchRowH
			}
			row++
			newIdx++
		case '-':
			if hit(oldIdx, editor.DiffOld) {
				return float32(seps)*searchSepH + float32(row)*searchRowH
			}
			row++
			oldIdx++
		}
	}
	return 0
}

func (m *Model) scrollToBlockLine(s *session, path string, side editor.DiffSide, buf int) {
	list := s.docList
	if list == nil {
		return
	}
	items := m.docItems(s)
	idx := -1
	for i, it := range items {
		if it.header && it.path == path {
			idx = i
			break
		}
	}
	if idx < 0 {
		return
	}
	b := s.doc.byPath[path]
	if b == nil {
		return
	}
	if idx+1 >= len(items) || items[idx+1].header || items[idx+1].path != path {
		list.ScrollTo(idx, style.Start)
		return
	}
	metaH := float32(len(b.meta)) * searchMetaH
	rowIdx := idx + 1
	list.Reveal(rowIdx, metaH+blockLineY(b, side, buf), searchRowH)
	if m.ctx == nil {
		return
	}
	m.ctx.After(24*time.Millisecond, func() {
		if s.docList != list {
			return
		}
		now := m.docItems(s)
		if rowIdx >= len(now) || now[rowIdx].header || now[rowIdx].path != path {
			return
		}
		key := fmt.Sprintf("%s|%d", path, s.layout.Peek())
		bs := s.blockStates[key]
		if bs == nil {
			return
		}
		list.Reveal(rowIdx, metaH+float32(bs.st.LineTop(side, buf)), searchRowH)
	})
}

func (m *Model) showNote(s *session, n diffComment) {
	m.showAt(s, n.FilePath, n.Line)
}

func (m *Model) showDraft(s *session, d *noteDraft) {
	m.showAt(s, d.path, d.line)
}

func (m *Model) showAt(s *session, path string, line int) {
	b := s.doc.byPath[path]
	if b == nil {
		return
	}
	if m.isFolded(s, b) {
		s.foldChoice[path] = false
	}
	side, buf, ok := b.anchor(line)
	if !ok {
		m.bump(s)
		return
	}
	m.bump(s)
	if m.ctx == nil {
		m.scrollToBlockLine(s, path, side, buf)
		return
	}
	m.ctx.After(16*time.Millisecond, func() { m.scrollToBlockLine(s, path, side, buf) })
}
