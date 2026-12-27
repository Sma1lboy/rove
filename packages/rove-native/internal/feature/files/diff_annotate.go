package files

import (
	"strings"
	"time"

	"github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui/editor"
)

func noteCardHeight(body string) float32 {
	rows := 0
	for _, line := range strings.Split(body, "\n") {
		rows += max(1, (len([]rune(line))+43)/44)
	}
	return float32(48 + rows*19)
}

func (m *Model) annotationHeight(s *session, key string, estimate float32) float32 {
	if h := s.dui.heights[key]; h > 0 {
		return h
	}
	return estimate
}

func (m *Model) annotateBlock(s *session, b *docBlock, bs *blockState) {
	anns := make([]editor.DiffAnnotation, 0, 2)
	covered := map[int]bool{}
	add := func(last int, key string, estimate float32) {
		side, buf := b.rowAnchor(last)
		anns = append(anns, editor.DiffAnnotation{Side: side, Line: buf, Height: m.annotationHeight(s, key, estimate), Key: key})
	}
	editing := m.editingIDs(s)
	for _, n := range s.notes {
		if n.FilePath != b.path || n.SentAt != nil && editing[n.ID] {
			continue
		}
		first, last, ok := b.locate(notePlaceOf(n))
		if !ok {
			continue
		}
		if n.SentAt == nil {
			for i := first; i <= last; i++ {
				covered[i] = true
			}
		}
		if !editing[n.ID] {
			add(last, "note|"+n.ID, noteCardHeight(n.Body))
		}
	}
	for _, d := range m.draftsFor(s.id) {
		if d.path != b.path || d.closed {
			continue
		}
		if _, last, ok := b.locate(d.place()); ok {
			add(last, "draft|"+d.id, composerAnnH)
		}
	}
	bs.covered = covered
	bs.st.Annotations = anns
	bs.st.Refresh()
}

func (m *Model) refreshAnnotations(s *session) {
	for path, bs := range s.blockStates {
		if b := s.doc.byPath[path]; b != nil {
			m.annotateBlock(s, b, bs)
		}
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
		bs := s.blockStates[path]
		if bs == nil {
			return
		}
		list.Reveal(rowIdx, metaH+float32(bs.st.LineTop(side, buf)), searchRowH)
	})
}

func (m *Model) showNote(s *session, n diffComment) {
	m.showAt(s, n.FilePath, notePlaceOf(n))
}

func (m *Model) showDraft(s *session, d *noteDraft) {
	d.closed = false
	m.draftsChanged(s)
	m.showAt(s, d.path, d.place())
}

func (m *Model) showAt(s *session, path string, p notePlace) {
	b := s.doc.byPath[path]
	if b == nil {
		m.revealItem(s, "")
		return
	}
	first, _, ok := b.locate(p)
	if !ok {
		m.revealItem(s, path)
		return
	}
	s.foldChoice[path] = false
	s.dui.cursor = diffCursor{on: true, path: path, row: first}
	m.applySearchMarks(s)
	m.bump(s)
	side, buf := b.rowAnchor(first)
	if m.ctx == nil {
		m.scrollToBlockLine(s, path, side, buf)
		return
	}
	m.ctx.After(16*time.Millisecond, func() { m.scrollToBlockLine(s, path, side, buf) })
}

func (m *Model) revealItem(s *session, path string) {
	if s.docList == nil {
		return
	}
	for i, it := range m.docItems(s) {
		if it.path == path && (it.header || it.adrift && path == "") {
			s.docList.ScrollTo(i, style.Start)
			return
		}
	}
}
