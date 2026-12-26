package files

import (
	"errors"
	"fmt"
	"sort"
	"strings"

	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/editor"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
)

type notePick struct {
	path      string
	side      editor.DiffSide
	lastBuf   int
	first     int
	last      int
	startLine int
	endLine   int
}

type noteDraft struct {
	id        string
	taskID    string
	path      string
	start     int
	line      int
	body      *ui.Signal[string]
	noteID    string
	from      string
	code      string
	before    *string
	alone     bool
	firstLine int
	closed    bool
	saving    bool
	err       string
}

const composerAnnH = 150

func (d *noteDraft) place() notePlace {
	return notePlace{start: d.start, line: d.line, code: d.code, before: d.before, alone: d.alone, firstLine: d.firstLine}
}

func (d *noteDraft) touched() bool {
	text := d.body.Peek()
	return strings.TrimSpace(text) != "" && text != d.from
}

func notePlaceOf(n diffComment) notePlace {
	return notePlace{start: n.StartLine, line: n.Line, code: n.Code}
}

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
	m.persistDrafts()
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

func (m *Model) draftLost(s *session, d *noteDraft) bool {
	b := s.doc.byPath[d.path]
	if b == nil {
		return true
	}
	_, _, ok := b.locate(d.place())
	return !ok
}

func (m *Model) editingIDs(s *session) map[string]bool {
	editing := map[string]bool{}
	for _, d := range m.draftsFor(s.id) {
		if d.noteID != "" && (!d.closed || m.draftLost(s, d)) {
			editing[d.noteID] = true
		}
	}
	return editing
}

type adriftItem struct {
	draft string
	note  string
}

func (m *Model) adrift(s *session, path string) []adriftItem {
	if s.doc.kind == "" {
		return nil
	}
	here := func(file string) bool {
		if path == "" {
			return s.doc.byPath[file] == nil
		}
		return file == path
	}
	var out []adriftItem
	for _, d := range m.draftsFor(s.id) {
		if here(d.path) && m.draftLost(s, d) {
			out = append(out, adriftItem{draft: d.id})
		}
	}
	editing := m.editingIDs(s)
	for _, n := range s.notes {
		if n.SentAt != nil || editing[n.ID] || !here(n.FilePath) {
			continue
		}
		if b := s.doc.byPath[n.FilePath]; b != nil {
			if _, _, ok := b.locate(notePlaceOf(n)); ok {
				continue
			}
		}
		out = append(out, adriftItem{note: n.ID})
	}
	return out
}

func (b *docBlock) gutterIndex(side editor.DiffSide, buf int) int {
	for i := range b.gutter {
		if s, at := b.rowAnchor(i); s == side && at == buf {
			return i
		}
	}
	for i, g := range b.gutter {
		if side == editor.DiffOld && g.kind != '+' && g.oldIdx == buf {
			return i
		}
		if side == editor.DiffNew && g.kind != '-' && g.newIdx == buf {
			return i
		}
	}
	return -1
}

func (b *docBlock) pickRows(path string, first, last int) notePick {
	side, buf := b.rowAnchor(last)
	return notePick{
		path: path, side: side, lastBuf: buf, first: first, last: last,
		startLine: displayLine(b.gutter[first]), endLine: displayLine(b.gutter[last]),
	}
}

func (m *Model) rangePick(b *docBlock, r editor.DiffLineRange) (notePick, bool) {
	from, to := b.gutterIndex(r.Side, r.Start), b.gutterIndex(r.Side, r.End)
	if from < 0 || to < 0 {
		return notePick{}, false
	}
	return b.pickRows(b.path, min(from, to), max(from, to)), true
}

func (m *Model) pickLines(s *session, path string, r editor.DiffLineRange) {
	s.pick = nil
	if b := s.doc.byPath[path]; b != nil && r != (editor.DiffLineRange{}) {
		if pick, ok := m.rangePick(b, r); ok {
			s.pick = &pick
			s.dui.cursor = diffCursor{on: true, path: path, row: pick.last, ranged: pick.first != pick.last, anchor: pick.first}
			m.focusKeys(s)
			m.applySearchMarks(s)
		}
	}
	m.syncLineActions(s)
}

func (m *Model) syncLineActions(s *session) {
	for path, bs := range s.blockStates {
		var acts []editor.DiffLineAction
		if s.pick != nil && s.pick.path == path {
			acts = []editor.DiffLineAction{{
				Side: s.pick.side,
				Line: s.pick.lastBuf,
				Key:  fmt.Sprintf("pick|%s|%d", path, s.pick.lastBuf),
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
	if pick, ok := m.rangePick(b, r); ok {
		m.openComposer(s, pick)
	}
}

func (m *Model) commentPick(s *session) {
	if s.pick == nil {
		return
	}
	m.openComposer(s, *s.pick)
}

func (m *Model) draftsChanged(s *session) {
	m.persistDrafts()
	m.refreshAnnotations(s)
	m.bump(s)
}

func (m *Model) openComposer(s *session, pick notePick) {
	b := s.doc.byPath[pick.path]
	if b == nil {
		return
	}
	s.pick = nil
	m.syncLineActions(s)
	for _, d := range m.draftsFor(s.id) {
		if d.noteID != "" || d.path != pick.path {
			continue
		}
		if _, last, ok := b.locate(d.place()); ok && last == pick.last {
			d.closed = false
			m.draftsChanged(s)
			return
		}
	}
	for _, d := range m.draftsFor(s.id) {
		if !d.touched() && !d.saving {
			m.dropDraft(s, d.id)
		}
	}
	p := b.anchorOf(pick.first, pick.last)
	start := pick.startLine
	if start == pick.endLine {
		start = 0
	}
	m.newDraft(s, &noteDraft{path: pick.path, start: start, line: pick.endLine, code: p.code, before: p.before, alone: p.alone, firstLine: p.firstLine})
	m.draftsChanged(s)
}

func (m *Model) editNote(s *session, n diffComment) {
	found := false
	for _, d := range m.draftsFor(s.id) {
		if d.noteID == n.ID {
			d.closed, found = false, true
		}
	}
	if !found {
		start := n.StartLine
		if start == n.Line {
			start = 0
		}
		m.newDraft(s, &noteDraft{path: n.FilePath, start: start, line: n.Line, code: n.Code, noteID: n.ID, from: n.Body, body: ui.NewSignal(n.Body)})
	}
	m.draftsChanged(s)
	m.showNote(s, n)
}

func addNoteArgs(taskID, path string, p notePlace, body string) map[string]any {
	args := map[string]any{"taskId": taskID, "filePath": path, "line": p.line, "body": body}
	if p.start > 0 && p.start < p.line {
		args["startLine"] = p.start
	}
	if p.code != "" {
		args["code"] = p.code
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
	taskID, path, place := s.id, d.path, placeNow(d.place(), s.doc.byPath[d.path])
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
				err = m.do("review.add", addNoteArgs(taskID, path, place, body), &out)
			}
			saved = out.Note
			return err
		}
		var out reviewNoteReply
		err := m.do("review.add", addNoteArgs(taskID, path, place, body), &out)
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
		m.draftsChanged(s)
	})
}

// leaveDraft is Escape in the composer.
func (m *Model) leaveDraft(s *session, id string) {
	d := m.findDraft(s, id)
	if d == nil || d.saving {
		return
	}
	switch {
	case m.draftLost(s, d):
		m.discardDraft(s, id)
		return
	case !d.touched():
		m.dropDraft(s, id)
	default:
		d.closed = true
	}
	m.draftsChanged(s)
	m.focusKeys(s)
}

func (m *Model) discardDraft(s *session, id string) {
	d := m.findDraft(s, id)
	if d == nil || d.saving {
		return
	}
	undo := d.touched()
	m.dropDraft(s, id)
	m.draftsChanged(s)
	if !undo {
		return
	}
	label := draftLabel(d)
	m.toastAction(fmt.Sprintf(i18n.Peek("files.discarded"), label), i18n.Peek("files.restoreNote"), func() {
		d.closed = false
		m.noteDrafts[m.draftKey(d.taskID, d.id)] = d
		m.draftsChanged(s)
	})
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
	target := m.engineTarget(s.id)
	var reply reviewSendReply
	m.async(func() error {
		return m.do("review.send", target(), &reply)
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
