package editorui

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/transfer"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/richtext"

	"rove-native/internal/desktop"
	"rove-native/internal/textdoc"
	"rove-native/internal/theme"
)

// The text column of rove-web's editor.
const (
	richColumn = 720
	richWide   = 560
	richTop    = 50
	richBottom = 96
)

// Gutter is the room beside the text at a width.
func Gutter(width float32) float32 {
	pad := float32(28)
	if width >= richWide {
		pad = 50.5
	}
	return max(pad, (width-richColumn)/2)
}

func richTheme(app theme.TypeScale) *richtext.Theme {
	th := &richtext.Theme{
		Text: DocInk, Caret: DocInk, Selection: DocSelection,
		CodeFont: theme.MonoFont, CodeBackground: DocInset,
		CodeBlockBackground: DocInset, CodeBlockRadius: 0.4,
		TableBorder: DocRule, TableHeaderBackground: DocInset, TableSpacing: 0.95,
		QuoteBar: DocRule, QuoteText: DocQuiet, QuoteBarWidth: 2,
		ParagraphSpacing: 0.95, Indent: 1.58,
		Checkbox: s.Palette.Accent,
	}
	body := ui.Untrack(app.Body)
	for i, size := range []float32{2, 1.5, 1.25, 1.1, 1, 1} {
		th.Headings[i] = richtext.HeadingStyle{Size: size, Weight: 600, Top: 28 / (size * body), Bottom: 12 / (size * body), LineHeight: 1.3}
	}
	return th
}

func (v *RichView) options(readOnly bool) richtext.EditorOptions {
	sz := typeScale(v.App)
	return richtext.EditorOptions{
		Label:       v.Name,
		Placeholder: trPeek("rich.placeholder"),
		Font:        "sans-serif",
		FontSize:    ui.Untrack(sz.Body),
		LineHeight:  1.7,
		ReadOnly:    readOnly,
		Theme:       richTheme(sz),
		OnChange:    func() { v.typed() },
		OnLink: func(url string) {
			if c := ui.Current(); readOnly || c != nil && c.Modifiers()&ui.Cmd != 0 {
				if low := strings.ToLower(url); v.OnPath != nil && !strings.Contains(low, "://") && !strings.HasPrefix(low, "mailto:") {
					v.OnPath(url)
				} else {
					openLink(url)
				}
			}
		},
		OnCommand: func(name string) bool {
			switch name {
			case "paste":
				return !readOnly && v.pasteMarkdown()
			case "copy":
				return v.copyMarkdown()
			case "cut":
				if readOnly || !v.copyMarkdown() {
					return false
				}
				v.RT.InsertText("")
				v.changed()
				return true
			}
			return false
		},
		OnLinkCommand: func() {
			v.editLink()
		},
		OnKey: func(key ui.Key, mods ui.Modifiers) bool {
			return v.key(key, mods, readOnly)
		},
		Spans:        v.marks,
		SpansVersion: v.find.spans.Get,
		Space:        v.space,
	}
}

// space opens the room rove-web puts between blocks of different kinds, which
// the theme only puts between body paragraphs.
func (v *RichView) space(p int) float32 {
	if p <= 0 || p >= len(v.index().starts) {
		return 0
	}
	st, prev := v.paraStyle(p), v.paraStyle(p-1)
	switch {
	case st.Heading > 0 || st.Row != richtext.NoRow:
		return 0
	case st.CodeBlock && prev.CodeBlock && st.CodeInfo != prev.CodeInfo,
		!st.CodeBlock && prev.CodeBlock, !st.Quote && prev.Quote,
		st.List == richtext.NoList && prev.List != richtext.NoList:
		return 14
	}
	return 0
}

func openLink(url string) {
	low := strings.ToLower(strings.TrimSpace(url))
	if strings.HasPrefix(low, "http://") || strings.HasPrefix(low, "https://") || strings.HasPrefix(low, "mailto:") {
		_ = desktop.OpenURL(url)
	}
}

func (v *RichView) copyMarkdown() bool {
	c := ui.Current()
	a, z := v.RT.Selection()
	if _, _, _, st := v.caretParagraph(); c == nil || a == z || st.CodeBlock || st.Row != richtext.NoRow {
		return false
	}
	picked := v.RT.Text().Slice(min(a, z), max(a, z))
	c.Clipboard().SetData(transfer.New(transfer.NewItem(
		transfer.Bytes(transfer.HTML, []byte(picked.HTML())),
		transfer.Bytes(transfer.Text, []byte(strings.TrimSuffix(picked.Markdown(), "\n"))),
	)))
	return true
}

func (v *RichView) pasteMarkdown() bool {
	c := ui.Current()
	if c == nil {
		return false
	}
	if _, _, _, st := v.caretParagraph(); st.CodeBlock || st.Row != richtext.NoRow {
		return false
	}
	d := c.Clipboard().Data(richtext.Format, transfer.HTML, richtext.RTF, transfer.Text)
	for _, rich := range []transfer.Format{richtext.Format, transfer.HTML, richtext.RTF} {
		if b, err := d.Read(rich); err == nil && len(b) > 0 {
			return false
		}
	}
	pasted := strings.ReplaceAll(c.Clipboard().Text(), "\r\n", "\n")
	if pasted == "" {
		return false
	}
	if a, z := v.RT.Selection(); a != z && strings.HasPrefix(pasted, "http") && LinkFrom(pasted) != "" {
		v.SetLink(pasted)
	} else if strings.ContainsAny(pasted, "*_`#[>|~\n") || strings.HasPrefix(pasted, "- ") {
		v.RT.Insert(richtext.ParseMarkdown(pasted))
	} else {
		return false
	}
	v.changed()
	return true
}

// typed follows an edit the user made: a "/" opens the block menu.
func (v *RichView) typed() {
	v.changed()
	a, c := v.RT.Selection()
	rs := v.runes()
	if a != c || c == 0 || c > len(rs) || v.slash.from >= 0 {
		return
	}
	r := rs[c-1]
	_, start, _, st := v.caretParagraph()
	if st.CodeBlock || st.Row != richtext.NoRow || st.Heading != 0 {
		return
	}
	if (r == '/' && (c-1 == start || rs[c-2] == ' ' || rs[c-2] == '\t')) || (r == '、' && c-1 == start) {
		v.slash.from = c - 1
		v.slash.pick.Set(0)
	}
}

func (v *RichView) key(key ui.Key, mods ui.Modifiers, readOnly bool) bool {
	if v.slash.at.Peek().on {
		items := v.slashItems()
		switch {
		case key == ui.KeyEscape:
			v.slash.from = -1
			v.slash.at.Set(anchor{})
			return true
		case len(items) == 0:
		case key == ui.KeyDown:
			v.slash.pick.Set((v.slash.pick.Peek() + 1) % len(items))
			return true
		case key == ui.KeyUp:
			v.slash.pick.Set((v.slash.pick.Peek() + len(items) - 1) % len(items))
			return true
		case (key == ui.KeyEnter || key == ui.KeyTab) && mods == 0:
			v.pickSlash(items[min(v.slash.pick.Peek(), len(items)-1)])
			return true
		}
	}
	switch {
	case mods == ui.Cmd && key == ui.KeyU:
		return true
	case mods == 0 && key == ui.KeyTab && !readOnly:
		if _, _, _, st := v.caretParagraph(); st.CodeBlock {
			v.RT.InsertText("  ")
			v.changed()
			return true
		}
		return false
	case mods == 0 && key == ui.KeyEnter && !readOnly:
		return v.cellBelow()
	case mods == ui.Cmd|ui.Shift && key == ui.KeyS && !readOnly:
		v.RT.ToggleStrikethrough()
		v.changed()
		return true
	case mods == ui.Cmd|ui.Shift && key == ui.KeyB && !readOnly:
		v.RT.ToggleQuote()
		v.changed()
		return true
	case mods == ui.Cmd|ui.Alt && key == ui.KeyC && !readOnly:
		v.RT.ToggleCodeBlock()
		v.changed()
		return true
	case mods == ui.Cmd && key == ui.KeyF:
		v.find.open.Set(true)
		v.find.spans.Set(v.find.spans.Peek() + 1)
		return true
	case mods == ui.Cmd && key == ui.KeyS:
		if v.OnSave != nil {
			v.OnSave()
		}
		return true
	case mods == ui.Cmd && key == ui.KeyEnter && !readOnly:
		return v.leaveCode()
	case key == ui.KeyEscape:
		if v.bubble.Peek().on {
			a, c := v.RT.Selection()
			v.hidden = [2]int{a, c}
			v.bubble.Set(anchor{})
			return true
		}
		if v.find.open.Peek() {
			v.closeFind()
			return true
		}
	}
	return false
}

// leaveCode starts a paragraph after the code block the caret is in.
func (v *RichView) leaveCode() bool {
	i, _, _, st := v.caretParagraph()
	if !st.CodeBlock {
		return false
	}
	all := parasOf(v.RT.Text())
	end := i + 1
	for end < len(all) && all[end].Style.CodeBlock && all[end].Style.CodeInfo == st.CodeInfo {
		end++
	}
	all = append(all[:end], append([]richtext.Paragraph{{}}, all[end:]...)...)
	v.replaceAll(all)
	at, _ := v.paraRange(end)
	v.RT.SetSelection(at, at)
	return true
}

// InTable reports whether the caret is in a table.
func (v *RichView) InTable() bool { return v.blockOf() == "table" }

// Element is the editor with what floats over it.
func (v *RichView) Element(readOnly bool) ui.Element {
	ui.OnCleanup(v.changed)
	ui.Watch(v.Doc.State.Get, func(_, _ textdoc.State) { v.sync() })
	box := ui.Box().Style(s.Position(s.Relative), s.Grow(1), s.Width(s.Fill), s.MinHeight(0), s.Background(DocPaper))
	v.frame = box
	box.Children(func() {
		size := box.Size()
		ed := richtext.Editor(v.RT, v.options(readOnly)).FocusRing(false)
		ed.Style(s.Width(s.Fill), s.Height(s.Fill), s.BorderWidth(0), s.Radius(0), s.Background(DocPaper),
			s.Dynamic(func() s.Attr {
				pad := Gutter(size.Get().Width)
				return s.Padding(richTop, pad, richBottom, pad)
			}))
		ed.OnPointer(func(e ui.PointerEvent) {
			switch e.Kind {
			case ui.PointerPress:
				v.pressed = true
				v.slash.from = -1
			case ui.PointerRelease, ui.PointerCancel:
				v.pressed = false
			}
		})
		ui.AfterFrame(func() {
			v.sync()
			v.place(ed, size.Peek(), readOnly)
		})
		if !readOnly {
			box.OnPointerMove(func(_, y float32) { v.hover(y) })
			v.handleView(size)
		}
		v.bubbleView()
		v.slashView()
		v.findView()
	})
	v.dialogs()
	return box
}
