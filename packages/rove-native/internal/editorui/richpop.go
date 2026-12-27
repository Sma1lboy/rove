package editorui

import (
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/richtext"
)

// anchor is where a popup over the text sits, in the editor's box.
type anchor struct {
	on    bool
	x, y  float32
	query string
}

type slashState struct {
	from int // the "/" that opened the menu, -1 for none
	at   *ui.Signal[anchor]
	pick *ui.Signal[int]
}

const (
	bubbleHeight = 34
	bubbleWidth  = 400
	slashWidth   = 240
	slashHeight  = 320
	slashRow     = 28
)

// place puts the popups where the last frame laid the text out.
func (v *RichView) place(ed ui.Element, size ui.Size, readOnly bool) {
	rect, seen := v.RT.CaretRect()
	a, c := v.RT.Selection()

	next := anchor{}
	if !readOnly && seen && a != c && !v.pressed && v.hidden != [2]int{a, c} && (ed.Focused() || v.bubble.Peek().on) {
		y := rect.Y - bubbleHeight - 6
		if y < 4 {
			y = rect.Y + rect.H + 6
		}
		next = anchor{on: true, x: max(4, min(rect.X-bubbleWidth/2, size.Width-bubbleWidth-4)), y: y}
	}
	v.bubble.Set(next)

	next = anchor{}
	if v.slash.from >= 0 {
		rs := v.runes()
		query, ok := slashQuery(rs, v.slash.from, a, c)
		switch {
		case !ok:
			v.slash.from = -1
		case seen:
			y := rect.Y + rect.H + 6
			if tall := min(slashHeight, float32(len(v.slashItemsFor(query)))*slashRow+8); y+tall > size.Height {
				y = max(4, rect.Y-tall-6)
			}
			next = anchor{on: true, x: max(4, min(rect.X, size.Width-slashWidth-4)), y: y, query: query}
		}
	}
	if next.query != v.slash.at.Peek().query {
		v.slash.pick.Set(0)
	}
	v.slash.at.Set(next)
}

// slashQuery is what was typed after the "/" at from, while it still reads as
// a command.
func slashQuery(rs []rune, from, a, c int) (string, bool) {
	if a != c || c <= from || c > len(rs) || (rs[from] != '/' && rs[from] != '、') {
		return "", false
	}
	query := string(rs[from+1 : c])
	if len([]rune(query)) > 24 || strings.ContainsAny(query, " \t\n/") {
		return "", false
	}
	return query, true
}

func (v *RichView) slashItemsFor(query string) []string {
	q := strings.ToLower(query)
	var out []string
	for _, b := range Blocks {
		if strings.Contains(strings.ToLower(trPeek("rich.blocks."+b)), q) || strings.Contains(blockWords[b], q) {
			out = append(out, b)
		}
	}
	return out
}

func (v *RichView) slashItems() []string { return v.slashItemsFor(v.slash.at.Peek().query) }

func (v *RichView) pickSlash(block string) {
	from := v.slash.from
	_, caret := v.RT.Selection()
	v.slash.from = -1
	v.slash.at.Set(anchor{})
	if from < 0 || caret <= from {
		return
	}
	v.RT.Edit(func(e *richtext.Edit) {
		e.ReplaceString(from, caret, "", richtext.Attributes{})
		e.Select(from, from)
	})
	if block != "text" {
		v.SetBlock(block)
	}
}

// floating is the frame of the popups over the text.
func floating(at func() (float32, float32)) []s.Attr {
	return []s.Attr{
		s.Position(s.Absolute), s.Radius(8), s.Background(DocControl),
		s.BorderWidth(1), s.BorderColor(DocEdge),
		s.Shadow(s.BoxShadow{Y: 4, Blur: 14, Color: s.RGBA(0, 0, 0, 0.16)}),
		s.Dynamic(func() s.Attr {
			x, y := at()
			return s.Of(s.Left(x), s.Top(y))
		}),
	}
}

func (v *RichView) bubbleView() {
	ui.Show(func() bool { return v.bubble.Get().on }, func() {
		bar := ui.Row().Role(ui.RoleToolbar).Label(func() string { return tr("rich.tools") }).KeepFocus()
		bar.Style(floating(func() (float32, float32) { p := v.bubble.Get(); return p.x, p.y })...)
		bar.Style(s.Height(bubbleHeight), s.Padding(2, 3), s.Gap(1), s.Align(s.Center))
		bar.Children(func() {
			mark := func(key, icon, label string, on func(richtext.Formatting) richtext.FormatState, run func()) {
				DocTool(v.App, Tool{Key: key, Icon: icon, Small: true, Click: run,
					Label: func() string { return tr(label) },
					On:    func() bool { return on(v.RT.Formatting()) == richtext.FormatOn }})
			}
			mark("bubble-bold", "bold", "rich.bold", func(f richtext.Formatting) richtext.FormatState { return f.Bold }, v.RT.ToggleBold)
			mark("bubble-italic", "italic", "rich.italic", func(f richtext.Formatting) richtext.FormatState { return f.Italic }, v.RT.ToggleItalic)
			mark("bubble-strike", "strikethrough", "rich.strike", func(f richtext.Formatting) richtext.FormatState { return f.Strikethrough }, v.RT.ToggleStrikethrough)
			mark("bubble-code", "code", "rich.inlineCode", func(f richtext.Formatting) richtext.FormatState { return f.Code }, v.RT.ToggleCode)
			link := Tool{Key: "bubble-link", Icon: "link", Small: true,
				Label: func() string { return tr("rich.link") },
				On:    func() bool { return v.RT.Formatting().Link != "" }}
			if v.RT.Formatting().Link != "" {
				link.Menu = v.linkMenu
			} else {
				link.Click = v.editLink
			}
			DocTool(v.App, link)
			if v.blockOf() != "table" {
				DocTool(v.App, Tool{Key: "bubble-type", Small: true, Chevron: true, Menu: v.typeMenu,
					Label: func() string { return tr("rich.turnInto") },
					Text:  func() string { return tr("rich.blocks." + v.blockOf()) }})
			}
			if v.OnNote == nil && v.OnQuote == nil {
				return
			}
			BarRule()
			if v.OnNote != nil {
				DocTool(v.App, Tool{Key: "bubble-note", Icon: "message-plus", Small: true, Click: v.OnNote,
					Label: func() string { return tr("docNotes.actionTitle") },
					Text:  func() string { return tr("rich.comment") }})
			}
			if v.OnQuote != nil {
				DocTool(v.App, Tool{Key: "bubble-send", Icon: "send", Small: true, Click: v.OnQuote,
					Label: func() string { return tr("editor.quote") }})
			}
		})
	})
}

func (v *RichView) linkMenu(m *ui.Menu) {
	m.Item(tr("rich.linkOpen")).OnClick(func() { openLink(v.RT.Formatting().Link) })
	m.Item(tr("rich.linkEdit")).OnClick(v.editLink)
	m.Item(tr("rich.linkRemove")).OnClick(func() { v.RT.SetLink("") })
}

func (v *RichView) slashView() {
	sz := typeScale(v.App)
	ui.Show(func() bool { return v.slash.at.Get().on && len(v.slashItemsFor(v.slash.at.Get().query)) > 0 }, func() {
		list := ui.ScrollView().Role(ui.RoleListBox).KeepFocus()
		list.Style(floating(func() (float32, float32) { p := v.slash.at.Get(); return p.x, p.y })...)
		list.Style(s.Width(slashWidth), s.MaxHeight(slashHeight), s.Padding(4))
		list.Children(func() {
			ui.DynamicOn(func() string { return v.slash.at.Get().query }, func(query string) {
				for i, block := range v.slashItemsFor(query) {
					row := ui.ButtonBase().Key("slash-" + block).Role(ui.RoleOption).
						OnClick(func() { v.pickSlash(block) }).
						OnHover(func(in bool) {
							if in {
								v.slash.pick.Set(i)
							}
						})
					row.Style(s.Width(s.Fill), s.Height(slashRow), s.Padding(0, 8), s.Radius(6), s.Align(s.Center), s.Justify(s.Start),
						s.Background(s.Transparent), s.BorderWidth(0),
						s.Dynamic(func() s.Attr {
							if v.slash.pick.Get() == i {
								return s.Background(s.Palette.SurfaceHover)
							}
							return s.Attr{}
						}))
					row.Children(func() {
						ui.Text(func() string { return tr("rich.blocks." + block) }).Style(s.FontSize(sz.Meta), s.TextColor(DocInk))
					})
				}
			})
		})
	})
}

func (v *RichView) findView() {
	sz := typeScale(v.App)
	ui.Show(func() bool { return v.find.open.Get() }, func() {
		bar := ui.Row().Style(
			s.Position(s.Absolute), s.Top(4), s.Right(6), s.Gap(2), s.Padding(4), s.Align(s.Center), s.Radius(8),
			s.Background(DocControl), s.BorderWidth(1), s.BorderColor(DocEdge),
		)
		bar.Children(func() {
			input := ui.TextInput(v.find.query).Placeholder(func() string { return tr("rich.findHint") }).
				Label(func() string { return tr("rich.find") }).Key("rich-find-query").AutoFocus()
			input.Style(inputStyle(v.App, sz)...)
			input.Style(s.Width(180))
			input.OnKey(func(e ui.KeyEvent) bool {
				switch e.Key {
				case ui.KeyEnter:
					if e.Mods == ui.Shift {
						v.step(-1)
					} else {
						v.step(1)
					}
					return true
				case ui.KeyEscape:
					v.closeFind()
					return true
				}
				return false
			})
			ui.Watch(v.find.query.Get, func(_, _ string) {
				caret, _ := v.RT.Selection()
				before := 0
				for _, hit := range v.hits() {
					if hit < caret {
						before++
					}
				}
				v.find.at.Set(before - 1)
				v.step(1)
			})
			ui.Text(func() string {
				if v.find.query.Get() == "" {
					return ""
				}
				n := len(v.hits())
				if n == 0 {
					return tr("rich.none")
				}
				at := min(max(v.find.at.Get(), 0), n-1)
				return strings.NewReplacer("{at}", strconv.Itoa(at+1), "{all}", strconv.Itoa(n)).Replace(tr("rich.count"))
			}).Style(s.MinWidth(48), s.FontSize(sz.Meta), s.TextAlign(s.Center), s.TextColor(DocQuiet))
			arrow := func(key, icon, label string, by int) {
				DocTool(v.App, Tool{Key: key, Icon: icon, Small: true, Click: func() { v.step(by) },
					Label: func() string { return tr(label) },
					Off:   func() bool { return len(v.hits()) == 0 }})
			}
			arrow("rich-find-prev", "chevron-up", "rich.previous", -1)
			arrow("rich-find-next", "chevron-down", "rich.next", 1)
			DocTool(v.App, Tool{Key: "rich-find-close", Icon: "close", Small: true, Click: v.closeFind,
				Label: func() string { return tr("editor.close") }})
		})
	})
}
