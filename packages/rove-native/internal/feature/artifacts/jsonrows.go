package artifacts

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/theme"
)

const jsonRowHeight = 24

var oneLine = strings.NewReplacer("\r\n", " ↵ ", "\n", " ↵ ", "\r", " ↵ ")

func (v *jsonView) renderTree(tree *jsonTree) {
	app := v.app
	sz := kit.Type(app)
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.BorderWidth(1, 0, 0, 0),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Focusable().Ref(&v.box).
		OnKey(v.onKey).
		Children(func() {
			list := ui.List(func() []jsonRow {
				v.rev.Get()
				nodes, depths := v.rows()
				out := make([]jsonRow, len(nodes))
				for i := range nodes {
					out[i] = jsonRow{node: nodes[i], depth: depths[i]}
				}
				return out
			}, func(r jsonRow) int { return r.node }, func(row jsonRow, _ ui.ListRow) {
				v.renderRow(sz, tree, row)
			}).RowHeight(jsonRowHeight).Overscan(8).
				Label(func() string { return tr("dataView.tree") })
			list.TrackScroll(keepScroll(v.key))
			v.list = list
			list.Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill))
			list.OnKey(v.onKey)
		})
}

func (v *jsonView) renderRow(sz theme.TypeScale, tree *jsonTree, row jsonRow) {
	app := v.app
	node, depth := row.node, row.depth
	hovered := ui.NewSignal(false)
	branch := jsonIsBranch(tree, node)
	opened := func() bool {
		v.rev.Get()
		return node < len(v.open) && v.open[node] != 0
	}
	mono := func(attrs ...s.Attr) []s.Attr {
		return append([]s.Attr{s.Font(themeMono()), s.FontSize(sz.Mono)}, attrs...)
	}
	subtle := s.TextColor(func() s.Color { return app.Palette.Get().Subtle })
	ui.Row().Key("json-row:"+itoa(node)).Role(ui.RoleButton).Style(
		s.Height(jsonRowHeight), s.Width(s.Fill), s.Align(s.Center), s.Gap(4), s.NoShrink(true),
		s.PaddingLeft(12+float32(min(depth, 24))*14), s.PaddingRight(12),
		s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			v.rev.Get()
			if v.cursor == node {
				return p.AccentSoft
			}
			if hovered.Get() {
				return p.Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).OnClick(func() {
		if v.box.Valid() {
			v.box.Focus()
		}
		v.cursor = node
		if branch {
			v.toggle(node)
		} else {
			v.bump()
		}
	}).Children(func() {
		ui.Box().Style(s.Width(12), s.Height(12), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
			if branch && tree.counts[node] > 0 {
				chevron := func(name string) {
					icons.Icon(name).Style(s.Width(12), s.Height(12), subtle)
				}
				ui.Show(opened, func() { chevron("chevron-down") }, func() { chevron("chevron-right") })
			}
		})
		if jsonIsKeyed(tree, node) {
			ui.DynamicOn(v.query.Get, func(q string) {
				p := app.Palette.Peek()
				ui.RichText(func() {
					ui.Spans(markedSpans(jsonKeyText(tree, node), q, p.Ink, p.AccentSoft))
					ui.Spans([]ui.Span{{Text: ":", Style: s.TextColor(p.Subtle)}})
				}).Style(mono(s.MaxWidth(s.Percent(60)), s.SingleLine(true))...)
			})
		} else if depth > 0 {
			idx := tree.names[node]
			if tree.lines && depth == 1 {
				idx++
			}
			ui.Text(itoa(idx)).Style(mono(s.NoShrink(true), subtle)...)
		}
		if !branch {
			kind := jsonKindOf(tree, node)
			p := app.Palette.Peek()
			tone := p.SyntaxKeyword
			switch kind {
			case jsonString:
				tone = p.SyntaxString
			case jsonNumber:
				tone = p.SyntaxNumber
			case jsonBroken:
				tone = p.Error
			}
			text := oneLine.Replace(jsonValueText(tree, node))
			ui.DynamicOn(v.query.Get, func(q string) {
				ui.RichText(func() {
					quote := []ui.Span{{Text: `"`, Style: s.TextColor(tone)}}
					if kind == jsonString {
						ui.Spans(quote)
					}
					ui.Spans(markedSpans(text, q, tone, p.AccentSoft))
					if kind == jsonString {
						ui.Spans(quote)
					}
				}).Style(mono(s.Grow(1), s.MinWidth(0), s.SingleLine(true))...)
			})
			return
		}
		count := tree.counts[node]
		around := "{" + kit.Grouped(float64(count)) + "}"
		if jsonKindOf(tree, node) == jsonArray {
			around = "[" + kit.Grouped(float64(count)) + "]"
		}
		ui.Text(around).Style(mono(s.NoShrink(true), subtle)...)
		if count == 0 {
			return
		}
		start := tree.starts[node]
		end := min(tree.ends[node], start+160, len(tree.text))
		brief := strings.Join(strings.Fields(strings.ToValidUTF8(tree.text[start:end], "")), " ")
		ui.Show(func() bool { return !opened() }, func() {
			ui.Text(brief).Style(mono(s.Grow(1), s.MinWidth(0), s.SingleLine(true), subtle)...)
		}, func() {})
	})
}

func (v *jsonView) onKey(k ui.KeyEvent) bool {
	nodes, _ := v.rows()
	if len(nodes) == 0 {
		return false
	}
	at := -1
	for i, n := range nodes {
		if n == v.cursor {
			at = i
			break
		}
	}
	to := func(i int) bool {
		v.cursor = nodes[max(0, min(i, len(nodes)-1))]
		v.bump()
		v.reveal()
		return true
	}
	switch k.Key {
	case ui.KeyDown:
		return to(at + 1)
	case ui.KeyUp:
		return to(at - 1)
	case ui.KeyPageDown:
		return to(at + 20)
	case ui.KeyPageUp:
		return to(at - 20)
	case ui.KeyHome:
		return to(0)
	case ui.KeyEnd:
		return to(len(nodes) - 1)
	}
	if v.cursor < 0 {
		return false
	}
	branch := jsonIsBranch(v.tree, v.cursor)
	open := v.cursor < len(v.open) && v.open[v.cursor] != 0
	switch k.Key {
	case ui.KeyEscape:
		v.cursor = -1
		v.bump()
	case ui.KeyEnter, ui.KeySpace:
		if branch {
			v.toggle(v.cursor)
		}
	case ui.KeyRight:
		if branch && !open {
			v.toggle(v.cursor)
		}
	case ui.KeyLeft:
		if open {
			v.toggle(v.cursor)
			return true
		}
		if parents := jsonParentsOf(v.tree, v.cursor); len(parents) > 0 {
			parent := parents[len(parents)-1]
			for i, n := range nodes {
				if n == parent {
					return to(i)
				}
			}
		}
	default:
		return false
	}
	return true
}
