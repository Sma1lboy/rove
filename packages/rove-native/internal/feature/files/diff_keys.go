package files

import (
	"cmp"
	"slices"

	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/editor"
)

type diffCursor struct {
	on     bool
	path   string
	row    int
	ranged bool
	anchor int
}

func (c diffCursor) span() (int, int) {
	if !c.ranged {
		return c.row, c.row
	}
	return min(c.row, c.anchor), max(c.row, c.anchor)
}

func (m *Model) cursorRanges(s *session, b *docBlock) []editor.DiffLineRange {
	c := s.dui.cursor
	if !c.on || c.path != b.path || c.row < 0 {
		return nil
	}
	lo, hi := c.span()
	var out []editor.DiffLineRange
	for i := lo; i <= hi && i < len(b.gutter); i++ {
		side, buf := b.rowAnchor(i)
		out = append(out, editor.DiffLineRange{Side: side, Start: buf, End: buf})
	}
	return out
}

func (m *Model) clampCursor(s *session) {
	c := &s.dui.cursor
	if !c.on {
		return
	}
	b := s.doc.byPath[c.path]
	if b == nil {
		*c = diffCursor{}
		return
	}
	c.row = min(c.row, len(b.gutter)-1)
	c.anchor = max(0, min(c.anchor, len(b.gutter)-1))
}

func (m *Model) cursorStep(s *session, by int) {
	type pos struct {
		path string
		row  int
	}
	c := s.dui.cursor
	var seq []pos
	at := -1
	for _, b := range s.doc.blocks {
		last := len(b.gutter) - 1
		if m.isFolded(s, b) {
			last = -1
		}
		for row := -1; row <= last; row++ {
			if c.on && c.path == b.path && c.row == row {
				at = len(seq)
			}
			seq = append(seq, pos{b.path, row})
		}
	}
	if len(seq) == 0 {
		return
	}
	next := 0
	if at >= 0 {
		next = max(0, min(len(seq)-1, at+by))
	}
	m.moveCursor(s, seq[next].path, seq[next].row)
}

func (m *Model) moveCursor(s *session, path string, row int) {
	c := s.dui.cursor
	s.dui.cursor = diffCursor{on: true, path: path, row: row, ranged: c.ranged && c.path == path && row >= 0, anchor: c.anchor}
	m.applySearchMarks(s)
	m.bump(s)
	b := s.doc.byPath[path]
	if b == nil || s.docList == nil {
		return
	}
	if row >= 0 {
		side, buf := b.rowAnchor(row)
		m.scrollToBlockLine(s, path, side, buf)
		return
	}
	for i, it := range m.docItems(s) {
		if it.header && it.path == path {
			s.docList.Reveal(i, 0, 30)
			return
		}
	}
}

func (m *Model) unsentPlaced(s *session) []diffComment {
	type at struct {
		block, row int
		note       diffComment
	}
	var found []at
	for _, n := range s.notes {
		b := s.doc.byPath[n.FilePath]
		if n.SentAt != nil || b == nil {
			continue
		}
		if first, _, ok := b.locate(notePlaceOf(n)); ok {
			found = append(found, at{slices.Index(s.doc.blocks, b), first, n})
		}
	}
	slices.SortFunc(found, func(a, b at) int { return cmp.Or(a.block-b.block, a.row-b.row) })
	out := make([]diffComment, len(found))
	for i, f := range found {
		out[i] = f.note
	}
	return out
}

func (m *Model) nextComment(s *session) {
	notes := m.unsentPlaced(s)
	if len(notes) == 0 {
		return
	}
	pick := notes[0]
	if c := s.dui.cursor; c.on {
		cur := slices.Index(s.doc.blocks, s.doc.byPath[c.path])
		for _, n := range notes {
			b := s.doc.byPath[n.FilePath]
			first, _, _ := b.locate(notePlaceOf(n))
			if at := slices.Index(s.doc.blocks, b); at > cur || at == cur && first > c.row {
				pick = n
				break
			}
		}
	}
	m.showNote(s, pick)
}

func (m *Model) focusKeys(s *session) {
	if s.dui.keys.Valid() {
		s.dui.keys.Focus()
	}
}

func (m *Model) reloadDiff(s *session) {
	m.loadDiffFiles(s, true)
	m.requestDoc(s, true)
	m.loadNotes(s)
}

func (m *Model) diffKey(s *session, k ui.KeyEvent) bool {
	if c := ui.Current(); c.FocusTakesText() && !c.FocusSelectsText() {
		return false
	}
	if k.Mods == ui.Ctrl && k.Key == ui.KeyC {
		m.app.RightPanel.Set("")
		return true
	}
	if k.Mods&^ui.Shift != 0 {
		return false
	}
	c := s.dui.cursor
	b := s.doc.byPath[c.path]
	onRow := c.on && b != nil && c.row >= 0 && !m.isFolded(s, b)
	switch k.Key {
	case ui.KeyJ, ui.KeyDown:
		m.cursorStep(s, 1)
	case ui.KeyK, ui.KeyUp:
		m.cursorStep(s, -1)
	case ui.KeyV:
		if onRow {
			s.dui.cursor.ranged = !c.ranged
			s.dui.cursor.anchor = c.row
			m.applySearchMarks(s)
			m.bump(s)
		}
	case ui.KeyC:
		if onRow {
			lo, hi := c.span()
			s.dui.cursor.ranged = false
			m.openComposer(s, b.pickRows(c.path, lo, hi))
		}
	case ui.KeyX:
		if !onRow {
			break
		}
		for _, n := range m.unsentPlaced(s) {
			if first, last, ok := b.locate(notePlaceOf(n)); ok && n.FilePath == c.path && c.row >= first && c.row <= last {
				m.dropNote(s, n)
				break
			}
		}
	case ui.KeyS:
		m.sendNotes(s)
	case ui.KeyZ:
		if c.on && b != nil {
			m.toggleFold(s, c.path)
			if m.isFolded(s, b) {
				m.moveCursor(s, c.path, -1)
			}
		}
	case ui.KeyR:
		m.reloadDiff(s)
	case ui.KeySlash:
		if s.dui.search.Valid() {
			s.dui.search.Focus()
		}
	case ui.KeyQ, ui.KeyEscape:
		m.app.RightPanel.Set("")
	default:
		return false
	}
	return true
}
