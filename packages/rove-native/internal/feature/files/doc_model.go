package files

import (
	"errors"
	"fmt"
	"rove-native/internal/theme"
	"strings"

	"github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/editor"

	"rove-native/internal/bridge"
)

// docView is the whole-tree changes document: one patch requested with
// path "." and split into per-file blocks ordered like rove-web.
type docView struct {
	seq     int
	want    string
	loading bool
	kind    string // "", "diff", "empty", "error", "note"
	errMsg  string
	text    string
	blocks  []*docBlock
	byPath  map[string]*docBlock
	added   int
	removed int
	listed  int
	hash    string
	shown   string
}

type blockState struct {
	hash    string
	st      *editor.DiffState
	gutter  gutterCache
	covered map[int]bool
}

type docItem struct {
	key    string
	header bool
	adrift bool
	path   string
	hash   string
}

func docHash(blocks []*docBlock) string {
	parts := make([]string, 0, len(blocks)*2)
	for _, b := range blocks {
		parts = append(parts, b.path, b.hash)
	}
	return contentHash(parts...)
}

func (m *Model) scopeArg(s *session) string {
	return diffScopeArg(s.scope.Peek(), s.pickedBase)
}

func (s *session) seenIn(scopeArg string) string {
	custom := ""
	if scopeArg == "task" {
		custom = s.pickedBase
	}
	return seenInOf(scopeArg, s.ws.Peek(), custom)
}

func (m *Model) isViewed(s *session, b *docBlock) bool {
	return viewedMark(s.marks[b.path], b.hash)
}

func (m *Model) isChangedAgain(s *session, b *docBlock) bool {
	return changedSinceViewed(s.marks[b.path], b.hash, s.seenIn(m.scopeArg(s)))
}

func (m *Model) isFolded(s *session, b *docBlock) bool {
	if v, ok := s.foldChoice[b.path]; ok {
		return v
	}
	return foldedByDefault(b.path) || m.isViewed(s, b)
}

func (m *Model) docItems(s *session) []docItem {
	d := &s.doc
	if d.kind != "diff" {
		return nil
	}
	items := make([]docItem, 0, len(d.blocks)*2)
	for _, b := range d.blocks {
		items = append(items, docItem{key: "h|" + b.path, header: true, path: b.path})
		body := docItem{key: "b|" + b.path + "|" + b.hash, path: b.path, hash: b.hash}
		lost := len(m.adrift(s, b.path)) > 0
		if !m.isFolded(s, b) && (b.hasHunks && (b.hasPatch || b.parseErr != "") || !b.hasHunks && len(b.meta) > 0) {
			items = append(items, body)
		}
		if lost {
			items = append(items, docItem{key: "a|" + b.path, adrift: true, path: b.path})
		}
	}
	if len(m.adrift(s, "")) > 0 {
		items = append(items, docItem{key: "a|", adrift: true})
	}
	return items
}

func (m *Model) ensureDoc(s *session) {
	if s.doc.kind == "" && !s.doc.loading {
		m.requestDoc(s, false)
	}
}

func (m *Model) docKey(s *session) (key, scopeArg, base string, turn int) {
	scopeArg = m.scopeArg(s)
	if scopeArg == "task" && s.pickedBase != "" {
		base = s.pickedBase
	}
	if scopeArg == "turn" {
		turn = s.turnPick
	}
	key = fmt.Sprintf("%s|%s|%v|%d", scopeArg, base, s.ws.Peek(), turn)
	return
}

func (m *Model) requestDoc(s *session, force bool) {
	if s.diffNotRepo {
		return
	}
	key, scopeArg, base, turn := m.docKey(s)
	d := &s.doc
	if d.want == key && (d.loading || (d.kind != "" && !force)) {
		return
	}
	s.docSeq++
	seq := s.docSeq
	if d.kind == "" {
		*d = docView{want: key, seq: seq, loading: true}
	} else {
		d.want = key
		d.seq = seq
		d.loading = true
	}
	s.docSig = s.diffSig
	m.bump(s)
	id := s.id
	ws := s.ws.Peek()
	var reply previewReply
	var blocks []*docBlock
	m.async(func() error {
		args := map[string]any{"taskId": id, "path": ".", "scope": scopeArg}
		if base != "" {
			args["base"] = base
		}
		if ws {
			args["ignoreWhitespace"] = true
		}
		if turn > 0 {
			args["turn"] = turn
		}
		if err := m.do("diff.file", args, &reply); err != nil {
			return err
		}
		if reply.Kind == "diff" {
			blocks = buildDocBlocks(reply.Text)
		}
		return nil
	}, func(err error) {
		m.finishDoc(s, seq, key, base, reply, blocks, err)
	})
}

func (m *Model) finishDoc(s *session, seq int, key, base string, pd previewReply, blocks []*docBlock, err error) {
	d := &s.doc
	if d.seq != seq || d.want != key {
		return
	}
	d.loading = false
	d.shown = key
	if strings.HasPrefix(key, "turn|") {
		s.turnShown = pd.Turn
	}
	if err != nil {
		var ae *bridge.APIError
		if errors.As(err, &ae) {
			switch ae.Code {
			case "NO_CHECKPOINT":
				d.kind, d.text, d.errMsg = "turnNone", "", ""
				d.blocks, d.byPath, d.hash = nil, nil, ""
				m.pruneStates(s)
				m.resetSearch(s)
				m.bump(s)
				return
			case "BAD_REF":
				if base != "" {
					s.pickedBase = ""
					m.persist(s)
					m.toast(ae.Message)
					m.bump(s)
					m.requestDoc(s, true)
					return
				}
			}
		}
		d.kind, d.errMsg = "error", errorText(err)
		d.blocks, d.byPath, d.hash = nil, nil, ""
		d.added, d.removed, d.listed = 0, 0, 0
		m.pruneStates(s)
		m.resetSearch(s)
		m.bump(s)
		return
	}
	if pd.Kind != "diff" {
		d.blocks, d.byPath, d.hash = nil, nil, ""
		d.added, d.removed, d.listed = 0, 0, 0
		switch pd.Kind {
		case "empty":
			d.kind, d.errMsg, d.text = "empty", "", ""
		case "error":
			d.kind, d.errMsg = "error", pd.Message
		default:
			d.kind, d.errMsg, d.text = "note", "", pd.Message
		}
		m.pruneStates(s)
		m.resetSearch(s)
		m.bump(s)
		return
	}
	if len(blocks) == 0 {
		d.kind, d.errMsg, d.blocks, d.byPath, d.hash = "empty", "", nil, nil, ""
		d.added, d.removed, d.listed = 0, 0, 0
		m.pruneStates(s)
		m.resetSearch(s)
		m.bump(s)
		return
	}
	hash := docHash(blocks)
	if d.kind == "diff" && d.hash == hash {
		d.errMsg = ""
		m.bump(s)
		return
	}
	byPath := make(map[string]*docBlock, len(blocks))
	added, removed, listed := 0, 0, 0
	for _, b := range blocks {
		byPath[b.path] = b
		added += b.added
		removed += b.removed
		if b.note != nil && (b.note.Kind == "unlisted" || b.note.Kind == "large") {
			listed++
		}
	}
	d.kind, d.errMsg, d.text = "diff", "", ""
	d.blocks, d.byPath = blocks, byPath
	d.added, d.removed, d.listed = added, removed, listed
	d.hash = hash
	m.pruneStates(s)
	m.clampCursor(s)
	s.diffHits = nil
	s.diffAt = 0
	m.applySearchMarks(s)
	m.bump(s)
	if s.searchQuery.Peek() != "" {
		m.recomputeSearch(s)
	}
}

func (m *Model) pruneStates(s *session) {
	for key, bs := range s.blockStates {
		b := s.doc.byPath[key]
		if b == nil || b.hash != bs.hash {
			delete(s.blockStates, key)
		}
	}
}

func (m *Model) blockDiffState(s *session, b *docBlock) *editor.DiffState {
	key := b.path
	if bs := s.blockStates[key]; bs != nil && bs.hash == b.hash {
		return bs.st
	}
	st := &editor.DiffState{}
	st.SetPatch(b.patch)
	st.Layout = editor.DiffUnified
	st.Indicators = editor.DiffClassic
	st.Inline = editor.DiffInlineWordAlt
	st.NoLineNumbers = true
	st.Font = editor.Font{Family: theme.MonoFont, Size: m.monoSize()}
	st.LineHeight = 1.4
	st.FitContent = true
	st.NoScrollbars = true
	st.KeepScrollbars = false
	st.Theme = m.edTheme
	st.RenderSeparator = docSeparator
	st.Wrap = true
	path := b.path
	st.LineSelection = true
	st.OnLineSelection = func(r editor.DiffLineRange) { m.pickLines(s, path, r) }
	st.OnGutterButton = func(r editor.DiffLineRange) { m.gutterComment(s, path, r) }
	st.RenderLineActions = func(bar ui.Element, a editor.DiffLineAction) { m.renderLineActions(bar, s, path, a) }
	st.RenderAnnotation = func(a editor.DiffAnnotation) { m.renderAnnotation(s, a) }
	if s.pick != nil && s.pick.path == path {
		st.LineActions = []editor.DiffLineAction{{
			Side: s.pick.side,
			Line: s.pick.lastBuf,
			Key:  fmt.Sprintf("pick|%s|%d", path, s.pick.lastBuf),
		}}
	}
	bs := &blockState{hash: b.hash, st: st}
	s.blockStates[key] = bs
	m.annotateBlock(s, b, bs)
	m.applyBlockMarks(s, b, st)
	return st
}

func (m *Model) toggleFold(s *session, path string) {
	b := s.doc.byPath[path]
	if b == nil {
		return
	}
	s.foldChoice[path] = !m.isFolded(s, b)
	m.bump(s)
}

func (m *Model) foldAll(s *session) {
	all := len(s.doc.blocks) > 0
	for _, b := range s.doc.blocks {
		if !m.isFolded(s, b) {
			all = false
			break
		}
	}
	for _, b := range s.doc.blocks {
		s.foldChoice[b.path] = !all
	}
	m.bump(s)
}

func (m *Model) allFolded(s *session) bool {
	if len(s.doc.blocks) == 0 {
		return false
	}
	for _, b := range s.doc.blocks {
		if !m.isFolded(s, b) {
			return false
		}
	}
	return true
}

func (m *Model) viewedCount(s *session) int {
	n := 0
	for _, b := range s.doc.blocks {
		if m.isViewed(s, b) {
			n++
		}
	}
	return n
}

func (m *Model) toggleViewed(s *session, path string) {
	b := s.doc.byPath[path]
	if b == nil {
		return
	}
	if m.isViewed(s, b) {
		delete(s.marks, path)
	} else {
		s.marks[path] = markValue(b.hash, s.seenIn(m.scopeArg(s)))
	}
	delete(s.foldChoice, path)
	m.persist(s)
	m.bump(s)
}

func (m *Model) nextFile(s *session) {
	list := s.docList
	if list == nil {
		return
	}
	items := m.docItems(s)
	if len(items) == 0 {
		return
	}
	first, last := list.Visible()
	if first < 0 {
		first = 0
	}
	if last > len(items) {
		last = len(items)
	}
	top := -1
	for i := first; i < last; i++ {
		if items[i].header {
			top = i
			break
		}
	}
	if top < 0 {
		for i := first - 1; i >= 0; i-- {
			if items[i].header {
				top = i
				break
			}
		}
	}
	for i := top + 1; i < len(items); i++ {
		if items[i].header {
			list.ScrollTo(i, style.Start)
			return
		}
	}
	if len(items) > 0 {
		list.ScrollTo(0, style.Start)
	}
}

func (m *Model) scopeChanged(s *session, _ int) {
	m.bump(s)
	m.requestDoc(s, false)
}

func (m *Model) wsChanged(s *session, _ bool) {
	m.bump(s)
	m.requestDoc(s, false)
}

func (m *Model) refreshDoc(s *session) {
	if !s.notesLoaded && !s.notesBusy {
		m.loadNotes(s)
	}
	if s.doc.kind == "turnNone" || s.doc.kind == "error" || s.doc.kind == "" {
		m.requestDoc(s, true)
		return
	}
	if s.diffSig != s.docSig {
		m.requestDoc(s, true)
	}
}

func docSeparator(sep ui.Element, info *editor.DiffSeparator) {
	if info.Lines > 0 {
		editor.DefaultSeparator(sep, info)
		return
	}
	sep.Style(style.Padding(0)).Children(func() {
		ui.Row().Style(style.Width(style.Fill), style.Height(style.Fill), style.Align(style.Center), style.Padding(0, 12)).Children(func() {
			ui.Text(info.Header).Style(
				style.Font(theme.MonoFont), style.FontSize(info.Font().Size), style.SingleLine(true),
				style.TextColor(style.Palette.TextMuted),
			)
		})
	})
}
