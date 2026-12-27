package editorui

import (
	"strings"
	"unicode/utf8"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/editor"

	"rove-native/internal/state"
	"rove-native/internal/textdoc"
	"rove-native/internal/theme"
)

type SourceView struct {
	App          *state.App
	Doc          *textdoc.TextDoc
	Name         string
	Buf          *editor.Buffer
	St           *editor.State
	applying     bool
	lastText     string
	lastRO       bool
	lastPals     theme.Palettes
	el           ui.Element
	focusPending bool
}

func NewSourceView(app *state.App, doc *textdoc.TextDoc, name string) *SourceView {
	text := doc.State.Peek().Text
	buf := editor.NewBuffer(text)
	buf.SetLanguage(editor.LanguageFor(name))
	prefs := app.Prefs.Peek()
	st := &editor.State{
		Buffer:      buf,
		SoftWrap:    true,
		Theme:       editorTheme(app.Palettes.Peek()),
		Font:        editor.Font{Family: theme.MonoFont, Size: float32(prefs.TermFontSize)},
		LineHeight:  1.5,
		Label:       name,
		LineNumbers: editor.LineNumbersOff,
		Placeholder: trPeek("rich.placeholder"),
	}
	sv := &SourceView{App: app, Doc: doc, Name: name, Buf: buf, St: st, lastText: text, lastPals: app.Palettes.Peek()}
	buf.OnEdit(func(_ editor.Snapshot, _ editor.Snapshot, _ []editor.Change) {
		if sv.applying {
			return
		}
		doc.Edit(fileText(buf))
	})
	return sv
}

func (sv *SourceView) sync() {
	st := sv.Doc.State.Get()
	if st.Phase == textdoc.PhaseReady && st.Text != sv.lastText {
		sv.lastText = st.Text
		if fileText(sv.Buf) != st.Text {
			sv.applying = true
			sv.merge(st.Text)
			sv.applying = false
		}
	}
	pals := sv.App.Palettes.Get()
	if pals != sv.lastPals {
		sv.lastPals = pals
		sv.St.Theme = editorTheme(pals)
		sv.St.Refresh()
	}
	prefs := sv.App.Prefs.Get()
	size := float32(prefs.TermFontSize)
	if sv.St.Font.Size != size {
		sv.St.Font.Size = size
		sv.St.Refresh()
	}
}

func (sv *SourceView) Element(readOnly bool, onSave func()) ui.Element {
	ui.AfterFrame(sv.sync)
	if sv.St.ReadOnly != readOnly {
		sv.St.ReadOnly = readOnly
		sv.St.Refresh()
	}
	ui.Watch(sv.Doc.State.Get, func(_, _ textdoc.State) { sv.sync() })
	ui.Watch(sv.App.Palettes.Get, func(_, _ theme.Palettes) { sv.sync() })
	ui.Watch(sv.App.Prefs.Get, func(_, _ state.Prefs) { sv.sync() })
	el := editor.View(sv.St).Style(s.Grow(1), s.Width(s.Fill), s.MinHeight(0))
	sv.el = el
	if sv.focusPending {
		sv.focusPending = false
		el.Focus()
	}
	if onSave != nil {
		el.OnKey(func(ev ui.KeyEvent) bool {
			if ev.Key == ui.KeyS && (ev.Mods == ui.Cmd || ev.Mods == ui.Ctrl) {
				onSave()
				return true
			}
			return false
		})
	}
	return el
}

func (sv *SourceView) Focus() {
	if sv.el.Valid() {
		sv.el.Focus()
		return
	}
	sv.focusPending = true
}

func (sv *SourceView) Find() {
	if !sv.St.Run(editor.FindReplace) {
		sv.St.Run(editor.Find)
	}
}

func (sv *SourceView) GoToLine() {
	sv.St.Run(editor.GoToLine)
}

func (sv *SourceView) Undo() { sv.St.Run(editor.Undo) }
func (sv *SourceView) Redo() { sv.St.Run(editor.Redo) }

func (sv *SourceView) Selection() (text string, fromLine, toLine int, ok bool) {
	sel := sv.St.Selection()
	if sel.Empty() {
		return "", 0, 0, false
	}
	start, end := sel.Start(), sel.End()
	text = sv.St.SelectedText()
	if text == "" {
		return "", 0, 0, false
	}
	from := sv.Buf.Pos(start)
	to := sv.Buf.Pos(max(start, end-1))
	return strings.TrimRight(text, "\n"), from.Line + 1, to.Line + 1, true
}

func (sv *SourceView) Wrap(before, after string) {
	sel := sv.St.Selection()
	if sel.Empty() {
		sv.Buf.Transact(func() {
			sv.Buf.Edit(editor.Edit{Start: sel.Head, End: sel.Head, Text: before + after})
			sv.St.Select(sel.Head+len(before), sel.Head+len(before))
		})
		return
	}
	text := sv.Buf.Slice(sel.Start(), sel.End())
	sv.Buf.Transact(func() {
		sv.Buf.Edit(editor.Edit{Start: sel.Start(), End: sel.End(), Text: before + text + after})
		sv.St.Select(sel.Start()+len(before), sel.Start()+len(before)+len(text))
	})
	sv.St.Refresh()
}

func (sv *SourceView) LinePrefix(prefix string) {
	sel := sv.St.Selection()
	start := sel.Start()
	lineStart := sv.Buf.Offset(editor.Pos{Line: sv.Buf.Pos(start).Line})
	if lineStart < start {
		sv.Buf.Edit(editor.Edit{Start: lineStart, End: lineStart, Text: prefix})
	} else {
		sv.Buf.Edit(editor.Edit{Start: lineStart, End: lineStart, Text: prefix})
	}
	sv.Doc.Edit(fileText(sv.Buf))
}

func (sv *SourceView) InsertBlock(text string) {
	sel := sv.St.Selection()
	start := sel.Start()
	pos := sv.Buf.Pos(start)
	lineStart := sv.Buf.Offset(editor.Pos{Line: pos.Line})
	ins := text
	cur := sv.Buf.Slice(lineStart, start)
	if strings.TrimSpace(cur) != "" {
		ins = "\n" + ins
	}
	sv.Buf.Edit(editor.Edit{Start: start, End: start, Text: ins})
	sv.Doc.Edit(fileText(sv.Buf))
}

func (sv *SourceView) Text() string { return fileText(sv.Buf) }

// fileText is the buffer as the file has it: String ends every line in \n.
func (sv *SourceView) merge(next string) {
	old := sv.Buf.String()
	lf := strings.ReplaceAll(strings.ReplaceAll(next, "\r\n", "\n"), "\r", "\n")
	head := 0
	for head < len(old) && head < len(lf) && old[head] == lf[head] {
		head++
	}
	for head > 0 && head < len(old) && !utf8.RuneStart(old[head]) {
		head--
	}
	tail := 0
	for tail < len(old)-head && tail < len(lf)-head && old[len(old)-1-tail] == lf[len(lf)-1-tail] {
		tail++
	}
	for tail > 0 && !utf8.RuneStart(old[len(old)-tail]) {
		tail--
	}
	sv.Buf.EditRemote(editor.Edit{Start: head, End: len(old) - tail, Text: lf[head : len(lf)-tail]})
	if fileText(sv.Buf) != next {
		sv.Buf.Reset(next)
	}
}

func fileText(b *editor.Buffer) string {
	var out strings.Builder
	_, _ = b.WriteTo(&out)
	return out.String()
}
