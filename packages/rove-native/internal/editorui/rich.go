package editorui

import (
	"fmt"
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/richtext"

	"rove-native/internal/desktop"
	"rove-native/internal/state"
	"rove-native/internal/textdoc"
)

type RichView struct {
	App     *state.App
	Doc     *textdoc.TextDoc
	Name    string
	RT      *richtext.Document
	last    string
	md      mdDoc
	version uint64

	StyleOpen   *ui.Signal[bool]
	LinkOpen    *ui.Signal[bool]
	InsertOpen  *ui.Signal[bool]
	OutlineOpen *ui.Signal[bool]
	FindOpen    *ui.Signal[bool]
	LinkURL     *ui.Signal[string]
	Query       *ui.Signal[string]
	FindCase    *ui.Signal[bool]
}

func NewRichView(app *state.App, doc *textdoc.TextDoc, name string) *RichView {
	v := &RichView{
		App: app, Doc: doc, Name: name,
		StyleOpen: ui.NewSignal(false), LinkOpen: ui.NewSignal(false),
		InsertOpen: ui.NewSignal(false), OutlineOpen: ui.NewSignal(false),
		FindOpen: ui.NewSignal(false), LinkURL: ui.NewSignal(""),
		Query: ui.NewSignal(""), FindCase: ui.NewSignal(false),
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
		v.RT.SetText(text)
	}
	v.version = v.RT.Version()
}

// sync takes text that came from outside the editor, such as another writer's.
func (v *RichView) sync() {
	v.changed()
	st := v.Doc.State.Get()
	if st.Phase == textdoc.PhaseReady && st.Text != v.last {
		v.load(st.Text)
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

func (v *RichView) Element(readOnly bool) ui.Element {
	ui.AfterFrame(v.sync)
	ui.OnCleanup(v.changed)
	ui.Watch(v.Doc.State.Get, func(_, _ textdoc.State) { v.sync() })
	opts := richtext.EditorOptions{
		Label:       v.Name,
		Placeholder: trPeek("rich.placeholder"),
		Font:        "sans-serif",
		ReadOnly:    readOnly,
		OnChange:    v.changed,
		OnLink: func(url string) {
			low := strings.ToLower(strings.TrimSpace(url))
			if strings.HasPrefix(low, "http://") || strings.HasPrefix(low, "https://") || strings.HasPrefix(low, "mailto:") {
				_ = desktop.OpenURL(url)
			}
		},
		OnLinkCommand: func() {
			v.LinkURL.Set(v.RT.Formatting().Link)
			v.LinkOpen.Set(true)
		},
		OnKey: func(key ui.Key, mods ui.Modifiers) bool {
			if key == ui.KeySlash && mods == 0 && !readOnly {
				a, c := v.RT.Selection()
				if a == c {
					rs := []rune(v.RT.Text().String())
					if c == 0 || (c <= len(rs) && rs[c-1] == '\n') {
						v.InsertOpen.Set(true)
						return true
					}
				}
			}
			return false
		},
		Theme: &richtext.Theme{CodeFont: "monospace"},
	}
	el := richtext.Editor(v.RT, opts).Style(s.Grow(1), s.Width(s.Fill), s.MinHeight(0))
	return el
}

func (v *RichView) MoveToHeading(index int) {
	t := v.RT.Text()
	start, _ := t.ParagraphRange(index)
	v.RT.SetSelection(start, start)
}

func (v *RichView) StepMatch(forward bool) {
	at, to := v.RT.Selection()
	if at > to {
		at, to = to, at
	}
	ms := v.matches()
	if len(ms) == 0 {
		return
	}
	pick := ms[0]
	if forward {
		for _, m := range ms {
			if m[2] >= to {
				pick = m
				break
			}
		}
	} else {
		pick = ms[len(ms)-1]
		for i := len(ms) - 1; i >= 0; i-- {
			if ms[i][2] <= at {
				pick = ms[i]
				break
			}
		}
	}
	v.RT.SetSelection(pick[0], pick[1])
}

func (v *RichView) matches() [][3]int {
	q := v.Query.Get()
	if q == "" {
		return nil
	}
	text := []rune(v.RT.Text().String())
	pat := []rune(q)
	if !v.FindCase.Get() {
		for i, r := range text {
			text[i] = []rune(strings.ToLower(string(r)))[0]
		}
		for i, r := range pat {
			pat[i] = []rune(strings.ToLower(string(r)))[0]
		}
	}
	qn := len(pat)
	if qn == 0 || qn > len(text) {
		return nil
	}
	var out [][3]int
	for i := 0; i+qn <= len(text); {
		ok := true
		for j := range qn {
			if text[i+j] != pat[j] {
				ok = false
				break
			}
		}
		if ok {
			out = append(out, [3]int{i, i + qn, i + qn})
			i += qn
			continue
		}
		i++
	}
	return out
}

func (v *RichView) InsertBlock(kind string) {
	md := ""
	block := false
	switch kind {
	case "table":
		md = "|  |  |\n| --- | --- |\n|  |  |"
		block = true
	case "rule":
		md = "---"
		block = true
	case "code":
		md = "```\n\n```"
		block = true
	default:
		return
	}
	a, c := v.RT.Selection()
	text := v.RT.Text().String()
	rs := []rune(text)
	lo, hi := min(a, c), max(a, c)
	prefix := ""
	suffix := ""
	if lo > 0 && lo <= len(rs) && rs[lo-1] != '\n' {
		prefix = "\n"
	}
	if hi < len(rs) && rs[hi] != '\n' {
		suffix = "\n"
	}
	full := prefix + md + suffix
	v.RT.Edit(func(e *richtext.Edit) {
		if block {
			e.ReplaceString(lo, hi, full, richtext.Attributes{})
			e.Select(lo+len([]rune(prefix))+len([]rune(md)), lo+len([]rune(prefix))+len([]rune(md)))
		}
	})
}

func (v *RichView) Toolbar(onSave func()) {
	sz := typeScale(v.App)
	fmtNow := func() richtext.Formatting { return v.RT.Formatting() }
	tool := func(label func() string, tip func() string, key string, on func() bool, run func()) ui.Element {
		attrs := append(buttonStyle(v.App, 26), s.Padding(0, 8))
		attrs = append(attrs, s.Dynamic(func() s.Attr {
			if on != nil && on() {
				return s.Background(s.Palette.Accent.Alpha(0.18))
			}
			return s.Attr{}
		}))
		b := ui.Button(label).Key(key).Tooltip(tip).OnClick(run).Style(attrs...)
		return b
	}
	onState := func(f func() bool) func() bool {
		return func() bool {
			return f()
		}
	}
	ui.Row().Style(
		s.Width(s.Fill), s.Padding(4, 8), s.Gap(4), s.Align(s.Center), s.Wrap(true),
		s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return v.App.Palette.Get().Line }),
	).Children(func() {
		styleBtn := ui.Button(func() string { return tr("rich.turnInto") }).Key("rich-style").
			Tooltip(func() string { return tr("rich.turnInto") }).
			OnClick(func() { v.StyleOpen.Set(!v.StyleOpen.Peek()) }).
			Style(buttonStyle(v.App, 26)...)
		ui.Popover(styleBtn, v.StyleOpen, func(panel ui.Element) {
			panel.Style(s.Width(160), s.Padding(4))
			item := func(label string, level int, kind string) {
				ui.Button(func() string { return tr(label) }).Key("rich-style-"+kind).
					OnClick(func() {
						v.StyleOpen.Set(false)
						switch kind {
						case "text":
							v.RT.SetHeading(0)
						case "h1":
							v.RT.SetHeading(1)
						case "h2":
							v.RT.SetHeading(2)
						case "h3":
							v.RT.SetHeading(3)
						case "bullets":
							v.RT.ToggleList(richtext.Bullets)
						case "numbers":
							v.RT.ToggleList(richtext.Numbers)
						case "tasks":
							v.RT.ToggleList(richtext.Tasks)
						case "quote":
							v.RT.ToggleQuote()
						case "code":
							v.RT.ToggleCodeBlock()
						}
					}).Style(s.Width(s.Fill), s.Padding(4, 8), s.FontSize(sz.Meta), s.Justify(s.Start),
					s.Background(s.Transparent), s.BorderWidth(0))
			}
			for _, b := range []string{"text", "h1", "h2", "h3", "bullets", "numbers", "tasks", "quote", "code"} {
				item("rich.blocks."+b, 0, b)
			}
		})
		tool(func() string { return tr("rich.bold") }, func() string { return tr("rich.bold") }, "rich-bold",
			onState(func() bool { return fmtNow().Bold == richtext.FormatOn }), v.RT.ToggleBold)
		tool(func() string { return "I" }, func() string { return tr("rich.italic") }, "rich-italic",
			onState(func() bool { return fmtNow().Italic == richtext.FormatOn }), v.RT.ToggleItalic)
		tool(func() string { return "U" }, func() string { return tr("rich.underline") }, "rich-underline",
			onState(func() bool { return fmtNow().Underline == richtext.FormatOn }), v.RT.ToggleUnderline)
		tool(func() string { return "S" }, func() string { return tr("rich.strike") }, "rich-strike",
			onState(func() bool { return fmtNow().Strikethrough == richtext.FormatOn }), v.RT.ToggleStrikethrough)
		tool(func() string { return "</>" }, func() string { return tr("rich.inlineCode") }, "rich-code",
			onState(func() bool { return fmtNow().Code == richtext.FormatOn }), v.RT.ToggleCode)
		linkBtn := ui.Button(func() string { return tr("rich.link") }).Key("rich-link").
			Tooltip(func() string { return tr("rich.link") }).
			OnClick(func() {
				v.LinkURL.Set(v.RT.Formatting().Link)
				v.LinkOpen.Set(!v.LinkOpen.Peek())
			}).Style(append(buttonStyle(v.App, 26),
			s.Dynamic(func() s.Attr {
				if v.RT.Formatting().Link != "" {
					return s.Background(s.Palette.Accent.Alpha(0.18))
				}
				return s.Attr{}
			}))...)
		ui.Popover(linkBtn, v.LinkOpen, func(panel ui.Element) {
			panel.Style(s.Width(300), s.Padding(8), s.Gap(6))
			ui.Text(func() string { return tr("rich.linkTitle") }).Style(
				s.FontSize(sz.Meta), s.TextColor(func() s.Color { return v.App.Palette.Get().Muted }),
			)
			ui.TextInput(v.LinkURL).Placeholder(func() string { return "https://" }).
				Key("rich-link-url").Style(inputStyle(v.App, sz)...).Focus()
			ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Justify(s.End)).Children(func() {
				ui.Show(func() bool { return v.RT.Formatting().Link != "" }, func() {
					ui.Button(func() string { return tr("rich.linkRemove") }).Key("rich-link-remove").
						OnClick(func() {
							v.RT.SetLink("")
							v.LinkOpen.Set(false)
						}).Style(buttonStyle(v.App, 26)...)
				}, func() {})
				ui.Button(func() string { return tr("rich.linkSave") }).Key("rich-link-save").
					OnClick(func() {
						url := strings.TrimSpace(v.LinkURL.Peek())
						low := strings.ToLower(url)
						if url == "" || strings.HasPrefix(low, "javascript:") {
							return
						}
						v.RT.SetLink(url)
						v.LinkOpen.Set(false)
					}).Style(primaryButtonStyle(v.App, 26)...)
			})
		})
		insertBtn := ui.Button(func() string { return tr("rich.insert") }).Key("rich-insert").
			Tooltip(func() string { return tr("rich.insert") }).
			OnClick(func() { v.InsertOpen.Set(!v.InsertOpen.Peek()) }).
			Style(buttonStyle(v.App, 26)...)
		ui.Popover(insertBtn, v.InsertOpen, func(panel ui.Element) {
			panel.Style(s.Width(170), s.Padding(4))
			row := func(label func() string, key string, run func()) {
				ui.Button(label).Key(key).OnClick(func() {
					v.InsertOpen.Set(false)
					run()
				}).Style(s.Width(s.Fill), s.Padding(4, 8), s.FontSize(sz.Meta), s.Justify(s.Start),
					s.Background(s.Transparent), s.BorderWidth(0))
			}
			row(func() string { return tr("rich.blocks.table") }, "rich-insert-table", func() { v.InsertBlock("table") })
			row(func() string { return tr("rich.blocks.code") }, "rich-insert-code", func() { v.InsertBlock("code") })
			row(func() string { return tr("rich.blocks.rule") }, "rich-insert-rule", func() { v.InsertBlock("rule") })
			row(func() string { return tr("rich.blocks.quote") }, "rich-insert-quote", v.RT.ToggleQuote)
		})
		outBtn := ui.Button(func() string { return tr("rich.outline") }).Key("rich-outline").
			Tooltip(func() string { return tr("rich.outline") }).
			OnClick(func() { v.OutlineOpen.Set(!v.OutlineOpen.Peek()) }).
			Style(buttonStyle(v.App, 26)...)
		ui.Popover(outBtn, v.OutlineOpen, func(panel ui.Element) {
			panel.Style(s.Width(220), s.MaxHeight(280), s.Padding(6), s.Gap(2))
			type head struct {
				index int
				level int
				text  string
			}
			var heads []head
			for i, p := range v.RT.Text().Paragraphs() {
				if p.Style.Heading > 0 {
					var b strings.Builder
					for _, r := range p.Runs {
						b.WriteString(r.Text)
					}
					t := strings.TrimSpace(b.String())
					if t != "" {
						heads = append(heads, head{i, p.Style.Heading, t})
					}
				}
			}
			if len(heads) == 0 {
				ui.Text(func() string { return tr("rich.noHeadings") }).Style(
					s.FontSize(sz.Meta), s.Padding(4, 8),
					s.TextColor(func() s.Color { return v.App.Palette.Get().Subtle }),
				)
				return
			}
			for _, h := range heads {
				item := h
				pad := float32((item.level - 1) * 8)
				ui.Button(item.text).Key(fmt.Sprintf("rich-outline-%d", item.index)).
					OnClick(func() {
						v.OutlineOpen.Set(false)
						v.MoveToHeading(item.index)
					}).Style(s.Width(s.Fill), s.Padding(4, 6), s.PaddingLeft(6+pad), s.FontSize(sz.Meta),
					s.Justify(s.Start), s.SingleLine(true), s.Background(s.Transparent), s.BorderWidth(0))
			}
		})
		tool(func() string { return "↶" }, func() string { return tr("rich.undo") }, "rich-undo", nil, func() { v.RT.Undo() })
		tool(func() string { return "↷" }, func() string { return tr("rich.redo") }, "rich-redo", nil, func() { v.RT.Redo() })
		ui.Button(func() string { return tr("rich.find") }).Key("rich-find").
			Tooltip(func() string { return tr("rich.find") }).
			OnClick(func() { v.FindOpen.Set(!v.FindOpen.Peek()) }).
			Style(buttonStyle(v.App, 26)...)
		ui.Box().Style(s.Grow(1))
		if onSave != nil {
			ui.Button(func() string { return tr("editor.save") }).Key("rich-save").OnClick(onSave).
				Style(buttonStyle(v.App, 26)...)
		}
	})
}

func (v *RichView) FindBar() {
	sz := typeScale(v.App)
	ui.Show(func() bool { return v.FindOpen.Get() }, func() {
		ui.Row().Style(
			s.Width(s.Fill), s.Padding(4, 8), s.Gap(6), s.Align(s.Center),
			s.Background(func() s.Color { return v.App.Palette.Get().Inset }),
		).Children(func() {
			ui.TextInput(v.Query).Placeholder(func() string { return tr("rich.findHint") }).
				Key("rich-find-query").Style(append(inputStyle(v.App, sz), s.Grow(1), s.MinWidth(80))...)
			ui.Text(func() string {
				ms := v.matches()
				if v.Query.Get() == "" {
					return ""
				}
				if len(ms) == 0 {
					return tr("rich.none")
				}
				at, to := v.RT.Selection()
				if at > to {
					at, to = to, at
				}
				cur := 0
				for i, m := range ms {
					if m[0] == at && m[1] == to {
						cur = i + 1
						break
					}
				}
				if cur == 0 {
					cur = 1
				}
				txt := fillKey("rich.count", "at", strconv.Itoa(cur))
				return fillKey(txt, "all", strconv.Itoa(len(ms)))
			}).Style(s.FontSize(sz.Meta), s.TextColor(func() s.Color { return v.App.Palette.Get().Muted }))
			ui.Button(func() string { return tr("rich.previous") }).Key("rich-find-prev").
				OnClick(func() { v.StepMatch(false) }).Style(buttonStyle(v.App, 24)...)
			ui.Button(func() string { return tr("rich.next") }).Key("rich-find-next").
				OnClick(func() { v.StepMatch(true) }).Style(buttonStyle(v.App, 24)...)
			ui.Button(func() string {
				if v.FindCase.Get() {
					return "Aa"
				}
				return "aa"
			}).Key("rich-find-case").
				OnClick(func() { v.FindCase.Set(!v.FindCase.Peek()) }).Style(buttonStyle(v.App, 24)...)
			ui.Button(func() string { return tr("editor.close") }).Key("rich-find-close").
				OnClick(func() { v.FindOpen.Set(false) }).Style(buttonStyle(v.App, 24)...)
		})
	}, func() {})
}
