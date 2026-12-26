package files

import (
	"fmt"
	"strings"
	"time"

	"github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui/editor"
)

const (
	searchRowH  = 16.8
	searchMetaH = 16.8
	searchSepH  = 32
)

// docHit is one search hit: a file header whose path matches, or a diff
// line inside a hunk. line is the 0-based line in that side's patch
// buffer, as MyGo's SetPatch numbers it; seps and row place the hit in
// the block's laid-out rows for scrolling.
type docHit struct {
	block  int
	path   string
	header bool
	side   editor.DiffSide
	line   int
	seps   int
	row    int
}

func computeDocHits(blocks []*docBlock, query string) []docHit {
	needle := strings.ToLower(query)
	if needle == "" {
		return nil
	}
	var hits []docHit
	for bi, b := range blocks {
		if strings.Contains(strings.ToLower(b.path), needle) {
			hits = append(hits, docHit{block: bi, path: b.path, header: true})
		}
		if !b.hasHunks {
			continue
		}
		lines := strings.Split(strings.TrimSuffix(b.chunk, "\n"), "\n")
		inHunk := false
		oldLine, newLine, row, seps := 0, 0, 0, 0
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
			text := line[1:]
			match := strings.Contains(strings.ToLower(text), needle)
			switch line[0] {
			case ' ':
				row++
				if match {
					hits = append(hits, docHit{block: bi, path: b.path, side: editor.DiffNew, line: newLine, seps: seps, row: row})
				}
				oldLine++
				newLine++
			case '+':
				row++
				if match {
					hits = append(hits, docHit{block: bi, path: b.path, side: editor.DiffNew, line: newLine, seps: seps, row: row})
				}
				newLine++
			case '-':
				row++
				if match {
					hits = append(hits, docHit{block: bi, path: b.path, side: editor.DiffOld, line: oldLine, seps: seps, row: row})
				}
				oldLine++
			}
		}
	}
	return hits
}

func (m *Model) searchQueryChanged(s *session, _ string) {
	m.recomputeSearch(s)
}

func (m *Model) resetSearch(s *session) {
	if len(s.searchHits) == 0 && s.searchAt == 0 {
		return
	}
	s.searchHits = nil
	s.searchAt = 0
	m.applySearchMarks(s)
}

func (m *Model) recomputeSearch(s *session) {
	q := s.searchQuery.Peek()
	if q == "" || s.doc.kind != "diff" {
		s.searchHits = nil
		s.searchAt = 0
		m.applySearchMarks(s)
		m.bump(s)
		return
	}
	s.searchHits = computeDocHits(s.doc.blocks, q)
	if len(s.searchHits) == 0 {
		s.searchAt = 0
		m.applySearchMarks(s)
		m.bump(s)
		return
	}
	at := 0
	top := m.topBlock(s)
	for i, h := range s.searchHits {
		if h.block >= top {
			at = i
			break
		}
	}
	m.gotoHit(s, at)
}

// topBlock is the block of the first file header in the list's view.
func (m *Model) topBlock(s *session) int {
	if s.docList == nil {
		return 0
	}
	first, _ := s.docList.Visible()
	items := m.docItems(s)
	for i := first; i >= 0 && i < len(items); i++ {
		if !items[i].header {
			continue
		}
		b := s.doc.byPath[items[i].path]
		if b == nil {
			return 0
		}
		for bi, bb := range s.doc.blocks {
			if bb == b {
				return bi
			}
		}
		return 0
	}
	return 0
}

func (m *Model) stepHit(s *session, by int) {
	if len(s.searchHits) == 0 {
		return
	}
	m.gotoHit(s, s.searchAt+by)
}

func (m *Model) gotoHit(s *session, i int) {
	n := len(s.searchHits)
	if n == 0 {
		return
	}
	i = ((i % n) + n) % n
	s.searchAt = i
	h := s.searchHits[i]
	if h.block >= 0 && h.block < len(s.doc.blocks) {
		b := s.doc.blocks[h.block]
		if m.isFolded(s, b) {
			s.foldChoice[b.path] = false
		}
	}
	m.applySearchMarks(s)
	m.bump(s)
	m.scrollToHit(s, h)
}

// applySearchMarks tints every matched line of each cached diff and the
// current hit more strongly, using the diff's selected-line look.
func (m *Model) applySearchMarks(s *session) {
	for key, bs := range s.blockStates {
		path, _, _ := strings.Cut(key, "|")
		b := s.doc.byPath[path]
		if b == nil {
			continue
		}
		m.applyBlockSearch(s, b, bs.st)
	}
}

func (m *Model) applyBlockSearch(s *session, b *docBlock, st *editor.DiffState) {
	var extra []editor.DiffLineRange
	var cur editor.DiffLineRange
	hasCur := false
	for i, h := range s.searchHits {
		if h.header || h.path != b.path {
			continue
		}
		r := editor.DiffLineRange{Side: h.side, Start: h.line, End: h.line + 1}
		if i == s.searchAt {
			cur, hasCur = r, true
		} else {
			extra = append(extra, r)
		}
	}
	st.SetExtraSelectedLines(extra)
	st.SetSelectedLines(cur, hasCur)
}

func hitY(b *docBlock, h docHit) float32 {
	row := h.row - 1
	if row < 0 {
		row = 0
	}
	return float32(len(b.meta))*searchMetaH + float32(h.seps)*searchSepH + float32(row)*searchRowH
}

func (m *Model) scrollToHit(s *session, h docHit) {
	list := s.docList
	if list == nil {
		return
	}
	items := m.docItems(s)
	idx := -1
	for i, it := range items {
		if it.header && it.path == h.path {
			idx = i
			break
		}
	}
	if idx < 0 {
		return
	}
	if h.header {
		list.ScrollTo(idx, style.Start)
		return
	}
	b := s.doc.byPath[h.path]
	if b == nil {
		return
	}
	if idx+1 >= len(items) || items[idx+1].header || items[idx+1].path != h.path {
		list.ScrollTo(idx, style.Start)
		return
	}
	rowIdx := idx + 1
	list.Reveal(rowIdx, hitY(b, h), searchRowH)
	if m.ctx == nil {
		return
	}
	// Once the block has laid out, place the hit exactly from the diff.
	m.ctx.After(24*time.Millisecond, func() {
		if s.docList != list {
			return
		}
		now := m.docItems(s)
		if rowIdx >= len(now) || now[rowIdx].header || now[rowIdx].path != h.path {
			return
		}
		key := fmt.Sprintf("%s|%d", h.path, s.layout.Peek())
		bs := s.blockStates[key]
		if bs == nil {
			return
		}
		y := float32(len(b.meta))*searchMetaH + float32(bs.st.LineTop(h.side, h.line))
		list.Reveal(rowIdx, y, searchRowH)
	})
}
