package editorui

import (
	"slices"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/richtext"

	"rove-native/internal/icons"
)

// blockAt is the block the handle stands by: its first paragraph and where
// that paragraph's first line is.
type blockAt struct {
	index   int
	y       float32
	item    bool
	pressed bool
	start   float32
	moved   bool
}

// unit is the paragraphs that move as one with paragraph i.
func unit(paras []richtext.Paragraph, i int) (from, to int) {
	from, to = i, i+1
	st := paras[i].Style
	switch {
	case st.Row != richtext.NoRow:
		for from > 0 && paras[from].Style.Row == richtext.BodyRow {
			from--
		}
		for to < len(paras) && paras[to].Style.Row == richtext.BodyRow {
			to++
		}
	case st.CodeBlock:
		same := func(p richtext.Paragraph) bool {
			return p.Style.CodeBlock && p.Style.CodeInfo == st.CodeInfo && p.Style.ID == st.ID
		}
		for from > 0 && same(paras[from-1]) {
			from--
		}
		for to < len(paras) && same(paras[to]) {
			to++
		}
	case st.List != richtext.NoList:
		for to < len(paras) && paras[to].Style.List != richtext.NoList && paras[to].Style.Indent > st.Indent {
			to++
		}
	}
	return from, to
}

// unitBefore is where the sibling above the unit at from starts.
func unitBefore(paras []richtext.Paragraph, from int) int {
	if from == 0 {
		return 0
	}
	at, st := from-1, paras[from].Style
	if st.List != richtext.NoList {
		for at > 0 && paras[at].Style.List != richtext.NoList && paras[at].Style.Indent > st.Indent {
			at--
		}
	}
	start, _ := unit(paras, at)
	return start
}

// moveParas moves paras[from:to] before paragraph target.
func moveParas(paras []richtext.Paragraph, from, to, target int) ([]richtext.Paragraph, int, bool) {
	if target >= from && target <= to {
		return nil, 0, false
	}
	moved := slices.Clone(paras[from:to])
	rest := slices.Concat(paras[:from], paras[to:])
	if target > to {
		target -= to - from
	}
	return slices.Insert(rest, target, moved...), target, true
}

func (v *RichView) move(from, to, target int) {
	out, at, ok := moveParas(parasOf(v.RT.Text()), from, to, target)
	if !ok {
		return
	}
	v.replaceAll(out)
	start, _ := v.RT.Text().ParagraphRange(at)
	v.RT.SetSelection(start, start)
}

func (v *RichView) hover(y float32) {
	if v.menu.Peek() || v.handle.Peek().pressed {
		return
	}
	paras := parasOf(v.RT.Text())
	for _, b := range v.RT.VisibleParagraphs() {
		if b.Index < len(paras) && y >= b.Top-7 && y < b.Top+b.Height+7 {
			from, _ := unit(paras, b.Index)
			top := b.Top
			if from != b.Index {
				start, _ := v.RT.Text().ParagraphRange(from)
				for _, o := range v.RT.VisibleParagraphs() {
					if o.Start == start {
						top = o.Top
					}
				}
			}
			v.handle.Set(blockAt{index: from, y: top, item: paras[from].Style.List != richtext.NoList})
			return
		}
	}
	v.handle.Set(blockAt{index: -1})
}

// landing is the paragraph a block dropped at y would go before, and where the
// line marking it is.
func (v *RichView) landing(y float32) (int, float32) {
	paras := parasOf(v.RT.Text())
	next, line := -1, float32(-1)
	for _, b := range v.RT.VisibleParagraphs() {
		if b.Index >= len(paras) {
			break
		}
		from, to := unit(paras, b.Index)
		if y < b.Top+b.Height/2 {
			return from, b.Top - 6
		}
		next, line = to, b.Top+b.Height+6
	}
	return next, line
}

func (v *RichView) handlePointer(box ui.Element) func(ui.PointerEvent) {
	return func(e ui.PointerEvent) {
		h := v.handle.Peek()
		y := e.Window.Y - box.LayoutBounds().Y
		switch e.Kind {
		case ui.PointerPress:
			if e.Button == 0 {
				h.pressed, h.start, h.moved = true, y, false
				v.handle.Set(h)
			}
		case ui.PointerMove:
			if h.pressed && (h.moved || y-h.start > 4 || h.start-y > 4) {
				h.moved = true
				v.handle.Set(h)
				_, line := v.landing(y)
				v.drop.Set(line)
			}
		case ui.PointerRelease:
			if !h.pressed {
				return
			}
			h.pressed = false
			v.handle.Set(h)
			v.drop.Set(-1)
			if !h.moved {
				v.menu.Set(true)
			} else if target, _ := v.landing(y); target >= 0 {
				paras := parasOf(v.RT.Text())
				if h.index < len(paras) {
					from, to := unit(paras, h.index)
					v.move(from, to, target)
				}
				v.handle.Set(blockAt{index: -1})
			}
		case ui.PointerCancel:
			h.pressed = false
			v.handle.Set(h)
			v.drop.Set(-1)
		}
	}
}

func (v *RichView) handleView(size ui.Reader[ui.Size]) {
	ui.Show(func() bool { return v.handle.Get().index >= 0 }, func() {
		grip := ui.ButtonBase().Key("block-handle").Role(ui.RoleButton).KeepFocus().
			Label(func() string { return tr("rich.block") }).Tooltip(func() string { return tr("rich.blockHint") })
		grip.Style(
			s.Position(s.Absolute), s.Width(19), s.Height(22), s.Radius(4), s.Align(s.Center), s.Justify(s.Center),
			s.Background(s.Transparent), s.BorderWidth(0), s.Cursor(s.CursorPointer),
			s.Hover(s.Background(s.Palette.SurfaceHover)),
			s.Dynamic(func() s.Attr {
				h := v.handle.Get()
				x := Gutter(size.Get().Width) - 26
				if h.item {
					x -= 21
				}
				return s.Of(s.Left(max(x, 1)), s.Top(h.y))
			}),
		)
		grip.Children(func() {
			icons.Icon("grip").Style(s.Width(14), s.Height(14), s.TextColor(DocQuiet))
		})
		grip.OnPointer(v.handlePointer(v.frame))
		ui.Popover(grip, v.menu, v.blockMenu)
	})
	ui.Show(func() bool { return v.drop.Get() >= 0 }, func() {
		ui.Box().Style(s.Position(s.Absolute), s.Height(2), s.Background(s.Palette.Accent),
			s.Dynamic(func() s.Attr {
				pad := Gutter(size.Get().Width)
				return s.Of(s.Left(pad), s.Top(v.drop.Get()-1), s.Width(size.Get().Width-2*pad))
			}))
	})
}

func (v *RichView) blockMenu(panel ui.Element) {
	panel.Style(s.Width(170), s.Padding(4))
	paras := parasOf(v.RT.Text())
	i := v.handle.Peek().index
	if i < 0 || i >= len(paras) {
		return
	}
	from, to := unit(paras, i)
	st := paras[from].Style
	sz := typeScale(v.App)
	clipboard := ui.Current().Clipboard()
	row := func(key, label string, danger bool, run func()) {
		b := ui.ButtonBase().Key("block-" + key).Role(ui.RoleButton).OnClick(func() {
			v.menu.Set(false)
			run()
			v.handle.Set(blockAt{index: -1})
		})
		b.Style(s.Width(s.Fill), s.Height(28), s.Padding(0, 8), s.Radius(6), s.Align(s.Center),
			s.Background(s.Transparent), s.BorderWidth(0), s.Hover(s.Background(s.Palette.SurfaceHover)))
		b.Children(func() {
			ui.Text(func() string { return tr(label) }).Style(s.FontSize(sz.Meta), s.TextColor(func() s.Color {
				if danger {
					return errorInk(v.App)
				}
				return v.App.Palette.Get().Ink
			}))
		})
	}
	if st.Row == richtext.NoRow && !isSource(st) {
		to := []string{"text", "h1", "h2", "h3", "quote", "code"}
		if st.List != richtext.NoList {
			to = []string{"bullets", "numbers", "tasks", "text"}
		}
		ui.Text(func() string { return tr("rich.changeTo") }).Style(s.Padding(4, 8), s.FontSize(sz.Meta), s.TextColor(DocQuiet))
		for _, block := range to {
			row(block, "rich.blocks."+block, false, func() {
				start, _ := v.RT.Text().ParagraphRange(from)
				v.RT.SetSelection(start, start)
				if v.blockOf() != block {
					v.SetBlock(block)
				}
			})
		}
		ui.Box().Style(s.Width(s.Fill), s.Height(1), s.Margin(4, 0), s.Background(DocRule))
	}
	row("up", "rich.moveUp", false, func() { v.move(from, to, unitBefore(paras, from)) })
	row("down", "rich.moveDown", false, func() {
		if to < len(paras) {
			_, after := unit(paras, to)
			v.move(from, to, after)
		}
	})
	row("copy", "rich.copy", false, func() {
		clipboard.SetText(richtext.TextOf(paras[from:to]...).Markdown())
		if v.OnCopied != nil {
			v.OnCopied(tr("rich.copied"))
		}
	})
	row("duplicate", "rich.duplicate", false, func() {
		copies := slices.Clone(paras[from:to])
		for i := range copies {
			copies[i].Style.ID = ""
		}
		v.replaceAll(slices.Insert(slices.Clone(paras), to, copies...))
	})
	row("delete", "rich.deleteBlock", true, func() {
		rest := slices.Concat(paras[:from], paras[to:])
		if len(rest) == 0 {
			rest = []richtext.Paragraph{{}}
		}
		v.replaceAll(rest)
	})
}
