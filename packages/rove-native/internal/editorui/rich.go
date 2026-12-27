package editorui

import (
	"slices"
	"strings"
	"unicode"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/richtext"

	"rove-native/internal/state"
	"rove-native/internal/textdoc"
)

// RichView is the formatted editor of one document.
type RichView struct {
	App  *state.App
	Doc  *textdoc.TextDoc
	Name string
	RT   *richtext.Document

	// What the document around the editor does with it.
	OnSave   func()
	OnNote   func()
	OnQuote  func()
	OnCopied func(msg string)
	OnPath   func(link string)
	Noted    func() []string // passages that carry a note

	last    string
	md      mdDoc
	version uint64

	find    findState
	slash   slashState
	bubble  *ui.Signal[anchor]
	handle  *ui.Signal[blockAt]
	drop    *ui.Signal[float32] // where a dragged block would land, -1 for none
	menu    *ui.Signal[bool]    // the block handle's menu
	cache   textIndex
	pressed bool
	frame   ui.Element // the editor's box
	hidden  [2]int     // the selection Escape hid the bubble for
	link    addressForm
	picture addressForm
}

func NewRichView(app *state.App, doc *textdoc.TextDoc, name string) *RichView {
	v := &RichView{
		App: app, Doc: doc, Name: name,
		find:   findState{open: ui.NewSignal(false), query: ui.NewSignal(""), at: ui.NewSignal(0), spans: ui.NewSignal(0)},
		slash:  slashState{from: -1, at: ui.NewSignal(anchor{}), pick: ui.NewSignal(0)},
		bubble: ui.NewSignal(anchor{}), handle: ui.NewSignal(blockAt{index: -1}),
		drop: ui.NewSignal(float32(-1)), menu: ui.NewSignal(false),
		link:    addressForm{open: ui.NewSignal(false), value: ui.NewSignal(""), bad: ui.NewSignal(false)},
		picture: addressForm{open: ui.NewSignal(false), value: ui.NewSignal(""), bad: ui.NewSignal(false)},
	}
	v.load(doc.State.Peek().Text)
	return v
}

func (v *RichView) load(src string) {
	md, text := openMarkdown(src)
	v.md, v.last = md, src
	if v.RT == nil {
		v.RT = richtext.NewDocument(text)
		v.RT.SetSelection(0, 0)
	} else {
		a, c := v.RT.Selection()
		v.RT.SetText(text)
		v.RT.SetSelection(min(a, text.Len()), min(c, text.Len()))
	}
	v.version = v.RT.Version()
}

// sync takes text that came from outside the editor, such as another writer's.
func (v *RichView) sync() {
	v.changed()
	st := v.Doc.State.Get()
	if st.Phase == textdoc.PhaseReady && st.Text != v.last {
		v.load(st.Text)
		v.slash.from = -1
	}
}

// changed hands the editor's text to the document after any edit, typed or
// made by a toolbar.
func (v *RichView) changed() {
	if v.RT.Version() == v.version || v.Doc.State.Peek().Phase != textdoc.PhaseReady {
		return
	}
	v.version = v.RT.Version()
	// An undo back to the loaded text writes the file as it was.
	md := v.md.save(v.RT.Text())
	if md == v.last {
		return
	}
	v.last = md
	v.Doc.Edit(md)
}

// Selected is the selection's text and the lines it covers.
func (v *RichView) Selected() (text string, from, to int, ok bool) {
	a, c := v.RT.Selection()
	rs := v.runes()
	lo, hi := min(a, c), min(max(a, c), len(rs))
	if lo >= hi {
		return "", 0, 0, false
	}
	text = strings.TrimRight(string(rs[lo:hi]), "\n")
	if text == "" {
		return "", 0, 0, false
	}
	line := func(at int) int { return 1 + strings.Count(string(rs[:at]), "\n") }
	return text, line(lo), line(hi - 1), true
}

// Show selects the first occurrence of passage and brings it into view.
func (v *RichView) Show(passage string) {
	needle := []rune(passage)
	if hits := occurrences(v.runes(), needle); len(hits) > 0 {
		v.RT.SetSelection(hits[0], hits[0]+len(needle))
		v.RT.ScrollToParagraph(v.paraOf(hits[0]), s.Center)
	}
}

// --- find ---

type findState struct {
	open  *ui.Signal[bool]
	query *ui.Signal[string]
	at    *ui.Signal[int]
	spans *ui.Signal[int] // counts what changes the highlights
}

func fold(rs []rune) []rune {
	for i, r := range rs {
		rs[i] = unicode.ToLower(r)
	}
	return rs
}

// occurrences returns where needle starts in hay, without overlaps.
func occurrences(hay, needle []rune) []int {
	var out []int
	n := len(needle)
	for i := 0; n > 0 && i+n <= len(hay); {
		if string(hay[i:i+n]) == string(needle) {
			out = append(out, i)
			i += n
			continue
		}
		i++
	}
	return out
}

func (v *RichView) hits() []int {
	if !v.find.open.Get() {
		return nil
	}
	q := v.find.query.Get()
	return occurrences(fold(slices.Clone(v.runes())), fold([]rune(q)))
}

// step moves to the next or previous hit and brings it into view.
func (v *RichView) step(by int) {
	hits := v.hits()
	if len(hits) == 0 {
		v.find.at.Set(0)
	} else {
		at := (v.find.at.Peek() + by + len(hits)) % len(hits)
		v.find.at.Set(at)
		v.RT.ScrollToParagraph(v.paraOf(hits[at]), s.Center)
	}
	v.find.spans.Set(v.find.spans.Peek() + 1)
}

func (v *RichView) closeFind() {
	if hits, at := v.hits(), v.find.at.Peek(); at >= 0 && at < len(hits) {
		v.RT.SetSelection(hits[at], hits[at]+len([]rune(v.find.query.Peek())))
	}
	v.find.open.Set(false)
	v.find.spans.Set(v.find.spans.Peek() + 1)
}

// marks highlights the hits and the noted passages of paragraph p.
func (v *RichView) marks(p int, _ richtext.ParagraphStyle, spans []ui.Span) []ui.Span {
	start, end := v.paraRange(p)
	if start >= end {
		return spans
	}
	text := fold(slices.Clone(v.runes()[start:end]))
	tint := make([]float32, len(text))
	paint := func(at, n int, alpha float32) {
		for i := max(at, 0); i < min(at+n, len(tint)); i++ {
			tint[i] = max(tint[i], alpha)
		}
	}
	if v.Noted != nil {
		for _, passage := range v.Noted() {
			needle := fold([]rune(passage))
			for _, at := range occurrences(text, needle) {
				paint(at, len(needle), 0.14)
			}
		}
	}
	if v.find.open.Peek() {
		needle := fold([]rune(v.find.query.Peek()))
		hits := v.hits()
		for i, hit := range hits {
			alpha := float32(0.18)
			if i == v.find.at.Peek() {
				alpha = 0.45
			}
			paint(hit-start, len(needle), alpha)
		}
	}
	return tintSpans(spans, tint)
}

// tintSpans splits spans where the tint of their runes changes.
func tintSpans(spans []ui.Span, tint []float32) []ui.Span {
	var out []ui.Span
	at, any := 0, false
	for _, span := range spans {
		rs := []rune(span.Text)
		for from := 0; from < len(rs); {
			alpha := func(i int) float32 {
				if at+i < len(tint) {
					return tint[at+i]
				}
				return 0
			}
			to := from + 1
			for to < len(rs) && alpha(to) == alpha(from) {
				to++
			}
			part := span
			part.Text = string(rs[from:to])
			if a := alpha(from); a > 0 {
				part.Style = s.Of(span.Style, s.Background(s.Palette.Accent.Alpha(a)))
				any = true
			}
			out = append(out, part)
			from = to
		}
		at += len(rs)
	}
	if !any {
		return spans
	}
	return out
}
