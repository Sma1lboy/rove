package artifacts

import (
	"fmt"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func themeMono() string { return theme.MonoFont }

type jsonRow struct {
	node  int
	depth int
}

type jsonView struct {
	app    *state.App
	ctx    *ui.Context
	taskID string
	path   string
	loader *fileLoader

	rev    *ui.Signal[int]
	query  *ui.Signal[string]
	search *ui.Signal[bool]

	tree       *jsonTree
	open       []byte
	cursor     int
	hits       []int
	hitAt      int
	found      bool
	parseAt    int
	paletteSeq int
	seq        int
	alive      bool
	list       *ui.ListElement[jsonRow, int]
	box        ui.Element
}

func jsonBody(app *state.App, ctx *ui.Context, taskID, path string) {
	v := &jsonView{
		app: app, ctx: ctx, taskID: taskID, path: path,
		rev:    ui.NewSignal(0),
		query:  ui.NewSignal(""),
		search: ui.NewSignal(false),
		cursor: -1,
		alive:  true,
	}
	v.loader = newFileLoader(app, ctx, taskID, path)
	v.loader.onChange = v.bump
	v.loader.onParts = func(parts *fileParts) {
		prev := v.tree
		prevOpen := v.open
		goAsync(func() {
			text, _ := decodeBytes(parts.bytes, "auto")
			tree := readJSON(path, text)
			if !parts.whole && tree.lines {
				if idx := strings.LastIndexByte(text, '\n'); idx >= 0 {
					tree = readJSON(path, text[:idx+1])
				}
			} else if !parts.whole {
				if tree.fault != nil && (tree.fault.problem == "end" || (tree.fault.problem == "string" && !strings.Contains(text[tree.fault.at:], "\n"))) {
					tree.fault = nil
				}
			}
			postToUI(app, func() {
				if !v.alive {
					return
				}
				v.tree = tree
				if prev != nil {
					v.open = carryOpen(prev, prevOpen, tree)
				} else {
					v.open = firstOpen(tree)
				}
				v.cursor = -1
				v.found = false
				v.hits = nil
				v.hitAt = 0
				v.runSearch()
				v.bump()
			})
		})
	}
	ui.OnCleanup(func() { v.alive = false })
	ui.WatchFunc(v.query.Get, func(_, _ string) { v.runSearch() }, nil)
	ui.WatchFunc(app.Palette.Get, func(_, _ theme.Palette) {
		if v.alive {
			v.paletteSeq++
			v.bump()
		}
	}, nil)
	v.loader.start()
	v.render()
}

func (v *jsonView) bump() { v.rev.Update(func(n int) int { return n + 1 }) }

func (v *jsonView) runSearch() {
	if v.tree == nil {
		return
	}
	q := v.query.Peek()
	if strings.TrimSpace(q) == "" {
		v.hits = nil
		v.found = false
		v.hitAt = 0
		return
	}
	v.seq++
	seq := v.seq
	tree := v.tree
	goAsync(func() {
		hits := findJSONNodes(tree, q)
		postToUI(v.app, func() {
			if !v.alive || seq != v.seq || v.tree != tree {
				return
			}
			v.hits = hits
			v.found = true
			v.hitAt = 0
			if len(hits) > 0 {
				v.show(hits[0])
			}
			v.bump()
		})
	})
}

func (v *jsonView) rows() ([]int, []int) {
	if v.tree == nil {
		return nil, nil
	}
	if v.open == nil {
		v.open = firstOpen(v.tree)
	}
	return shownJSONRows(v.tree, v.open)
}

func (v *jsonView) show(node int) {
	if v.tree == nil {
		return
	}
	for _, parent := range jsonParentsOf(v.tree, node) {
		if parent < len(v.open) && v.open[parent] == 0 && jsonIsBranch(v.tree, parent) {
			v.open[parent] = 1
		}
	}
	v.cursor = node
}

func (v *jsonView) toggle(node int) {
	if v.tree == nil || node >= len(v.open) {
		return
	}
	if !jsonIsBranch(v.tree, node) {
		return
	}
	if v.open[node] != 0 {
		v.open[node] = 0
	} else {
		v.open[node] = 1
	}
	v.bump()
}

func (v *jsonView) setAll(on bool) {
	if v.tree == nil {
		return
	}
	next := make([]byte, len(v.open))
	if on {
		for node := range next {
			if jsonIsBranch(v.tree, node) {
				next[node] = 1
			}
		}
	} else if len(next) > 0 {
		next[0] = 1
	}
	v.open = next
	v.cursor = -1
	v.bump()
}

func (v *jsonView) step(by int) {
	if len(v.hits) == 0 {
		return
	}
	v.hitAt = (v.hitAt + by + len(v.hits)) % len(v.hits)
	v.show(v.hits[v.hitAt])
	v.bump()
}

func (v *jsonView) clearSearch() {
	v.query.Set("")
	v.search.Set(false)
}

func (v *jsonView) probeReading() string {
	l := v.loader
	if l.progressRead > 0 && l.progressRead < l.progressTotal {
		return fill(tr("dataView.reading"), "read", sizeText(l.progressRead), "total", sizeText(l.progressTotal))
	}
	return ""
}

func (v *jsonView) render() {
	app := v.app
	sz := kit.Type(app)
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.MinWidth(0)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Height(38), s.Padding(0, 12), s.Gap(8), s.Align(s.Center)).Children(func() {
			search := searchField(app, v.query, "json-search", "dataView.searchTree", "dataView.searchTree", func(shift bool) bool {
				if shift {
					v.step(-1)
				} else {
					v.step(1)
				}
				return true
			})
			search.Style(s.Grow(1), s.MinWidth(0), s.Height(28), s.Padding(4, 10, 4, 30), s.Radius(8),
				s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				s.Background(s.Transparent), s.FontSize(sz.Meta),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
				s.FocusWithin(s.BorderColor(s.Palette.Accent)))
			ui.Show(func() bool {
				v.rev.Get()
				return v.found && strings.TrimSpace(v.query.Get()) != ""
			}, func() {
				ui.Text(func() string {
					v.rev.Get()
					if len(v.hits) == 0 {
						return tr("dataView.noHits")
					}
					suffix := ""
					if len(v.hits) >= maxJSONHits {
						suffix = "+"
					}
					return itoa(v.hitAt+1) + " / " + itoa(len(v.hits)) + suffix
				}).Style(s.FontSize(sz.Meta), s.NoShrink(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
			}, func() {})
			ui.Show(func() bool { v.rev.Get(); return v.found && len(v.hits) > 1 }, func() {
				kit.IconButton(app, kit.IconButtonProps{Key: "json-prev", Icon: "chevron-up", IconSize: 14, Label: func() string { return tr("dataView.previous") }, OnClick: func() { v.step(-1) }})
				kit.IconButton(app, kit.IconButtonProps{Key: "json-next", Icon: "chevron-down", IconSize: 14, Label: func() string { return tr("dataView.next") }, OnClick: func() { v.step(1) }})
			}, func() {})
			kit.IconButton(app, kit.IconButtonProps{Key: "json-open-all", Icon: "expand", IconSize: 14, Label: func() string { return tr("dataView.openAll") }, OnClick: func() { v.setAll(true) }})
			kit.IconButton(app, kit.IconButtonProps{Key: "json-close-all", Icon: "collapse", IconSize: 14, Label: func() string { return tr("dataView.closeAll") }, OnClick: func() { v.setAll(false) }})
		})
		ui.Box().Style(s.Width(s.Fill), s.Height(1), s.NoShrink(true),
			s.Background(func() s.Color { return app.Palette.Get().Line }))
		ui.Show(func() bool { v.rev.Get(); return v.loader.loading && v.loader.parts == nil }, func() {
			ui.Show(func() bool { v.rev.Get(); return v.probeReading() != "" }, func() {
				noteLine(app, func() string { v.rev.Get(); return v.probeReading() })
			}, func() {})
			pendingRows(app, 8, 8, 12, 8, 12)
		}, func() {
			ui.Show(func() bool { v.rev.Get(); return v.loader.errTxt != "" && v.loader.parts == nil }, func() {
				errorRow(app, func() string { v.rev.Get(); return v.loader.errTxt },
					func() { v.loader.retry() }, "json-retry", 10, 12, 10, 12)
			}, func() {
				v.renderBody()
			})
		})
	})
}

func (v *jsonView) renderBody() {
	app := v.app
	ui.Show(func() bool { v.rev.Get(); return v.loader.stale }, func() {
		noteLine(app, func() string { return tr("artifact.stale") })
	}, func() {})
	ui.Show(func() bool { v.rev.Get(); return v.loader.errTxt != "" }, func() {
		errorRow(app, func() string { v.rev.Get(); return v.loader.errTxt },
			func() { v.loader.retry() }, "json-retry", 8, 12, 4, 12)
	}, func() {})
	ui.Show(func() bool { v.rev.Get(); p := v.loader.parts; return p != nil && !p.whole }, func() {
		ui.Row().Style(s.Width(s.Fill), s.Padding(0, 12, 4, 12), s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
			ui.Text(func() string {
				v.rev.Get()
				parts := v.loader.parts
				if parts == nil {
					return ""
				}
				return fill(tr("dataView.partly"), "shown", sizeText(int64(len(parts.bytes))), "size", sizeText(parts.size))
			}).Style(s.FontSize(kit.Type(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
			ui.Show(func() bool { v.rev.Get(); p := v.loader.parts; return p != nil && int64(len(p.bytes)) < mostBytes }, func() {
				ui.Button(func() string {
					if v.rev.Get(); v.loader.progressRead > 0 && v.loader.progressRead < v.loader.progressTotal {
						return fill(tr("dataView.reading"), "read", sizeText(v.loader.progressRead), "total", sizeText(v.loader.progressTotal))
					}
					return tr("dataView.readAll")
				}).Key("json-read-more").OnClick(func() { v.loader.readMore() }).
					Style(linkButtonStyle(app, kit.Type(app))...)
			}, func() {})
		})
	}, func() {})
	ui.DynamicOn(func() string {
		v.rev.Get()
		if v.tree == nil {
			return ""
		}
		return fmt.Sprintf("%p|%d|%d", v.tree, len(v.tree.kinds), v.paletteSeq)
	}, func(key string) {
		if v.tree == nil {
			pendingRows(app, 8, 8, 12, 8, 12)
			return
		}
		tree := v.tree
		ui.Show(func() bool { v.rev.Get(); return tree.fault != nil && len(tree.kinds) > 0 }, func() {
			noteLine(app, func() string {
				v.rev.Get()
				line, col := jsonPlaceOf(tree.text, tree.fault.at)
				return fill(tr("dataView.fault"),
					"line", itoa(line), "column", itoa(col),
					"problem", tr("dataView.problem."+tree.fault.problem))
			})
		}, func() {})
		ui.Show(func() bool { v.rev.Get(); return tree.brokenLines > 0 }, func() {
			noteLine(app, func() string {
				v.rev.Get()
				if tree.brokenLines == 1 {
					return tr("dataView.brokenLinesOne")
				}
				return fill(tr("dataView.brokenLines"), "count", itoa(tree.brokenLines))
			})
		}, func() {})
		ui.Show(func() bool { v.rev.Get(); return len(tree.kinds) == 0 }, func() {
			placeholderLine(app, func() string {
				v.rev.Get()
				if strings.TrimSpace(tree.text) == "" {
					return tr("dataView.empty")
				}
				line, col := 1, 1
				if tree.fault != nil {
					line, col = jsonPlaceOf(tree.text, tree.fault.at)
				}
				return fill(tr("dataView.notJson"), "line", itoa(line), "column", itoa(col))
			})
		}, func() {
			v.renderTree(tree)
		})
		ui.Show(func() bool { v.rev.Get(); return v.cursor >= 0 && v.tree != nil && v.cursor < len(v.tree.kinds) }, func() {
			picked := v.cursor
			valueStrip(app, v.ctx,
				func() string { return jsonPathOf(tree, picked) },
				func() string { return jsonFullValue(tree, picked) },
				true,
				func() { v.cursor = -1; v.bump() },
			)
		}, func() {})
	})
}

func (v *jsonView) renderTree(tree *jsonTree) {
	app := v.app
	sz := kit.Type(app)
	list := ui.List(func() []jsonRow {
		v.rev.Get()
		nodes, depths := v.rows()
		out := make([]jsonRow, len(nodes))
		for i := range nodes {
			out[i] = jsonRow{node: nodes[i], depth: depths[i]}
		}
		return out
	}, func(r jsonRow) int { return r.node }, func(row jsonRow, _ ui.ListRow) {
		v.renderRow(app, sz, tree, row)
	}).RowHeight(24).Overscan(8).
		Label(func() string { return tr("dataView.tree") }).
		Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill))
	v.list = list
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).
		Focusable().Ref(&v.box).
		OnKey(func(k ui.KeyEvent) bool { return v.onKey(k) }).
		Children(func() {
			list.Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill))
		})
}

func (v *jsonView) renderRow(app *state.App, sz theme.TypeScale, tree *jsonTree, row jsonRow) {
	node, depth := row.node, row.depth
	hovered := ui.NewSignal(false)
	branch := jsonIsBranch(tree, node)
	opened := func() bool {
		v.rev.Get()
		return node < len(v.open) && v.open[node] != 0
	}
	selected := func() bool {
		v.rev.Get()
		return v.cursor == node
	}
	el := ui.Row().Key("json-row:"+itoa(node)).Style(
		s.Height(24), s.Width(s.Fill), s.Align(s.Center), s.Gap(4), s.NoShrink(true),
		s.PaddingLeft(12+float32(min(depth, 24))*14), s.PaddingRight(12),
		s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if selected() {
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
	})
	el.Children(func() {
		ui.Box().Style(s.Width(12), s.Height(12), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
			if branch && tree.counts[node] > 0 {
				iconStyle := func(el ui.Element) ui.Element {
					return el.Style(s.Width(10), s.Height(10),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
				}
				ui.Show(opened, func() { iconStyle(icons.Icon("chevron-down")) }, func() {
					iconStyle(icons.Icon("chevron-right"))
				})
			}
		})
		if jsonIsKeyed(tree, node) {
			ui.RichText(func() {
				ui.Spans(markedSpans(jsonKeyText(tree, node), v.query.Peek(), app.Palette.Peek().Ink, app.Palette.Peek().AccentSoft))
				ui.Spans([]ui.Span{{Text: ":", Style: s.TextColor(app.Palette.Peek().Subtle)}})
			}).Style(s.Font(themeMono()), s.FontSize(sz.Mono), s.NoShrink(false), s.MaxWidth(s.Percent(60)), s.SingleLine(true))
		} else if depth > 0 {
			idx := tree.names[node]
			if tree.lines && depth == 1 {
				idx++
			}
			ui.Text(func() string { return itoa(idx) }).Style(
				s.Font(themeMono()), s.FontSize(sz.Mono), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}
		if !branch {
			kind := jsonKindOf(tree, node)
			tone := func() s.Color {
				p := app.Palette.Peek()
				switch kind {
				case jsonString:
					return p.SyntaxString
				case jsonNumber:
					return p.SyntaxNumber
				case jsonBroken:
					return p.Error
				}
				return p.SyntaxKeyword
			}
			text := strings.NewReplacer("\r\n", " ↵ ", "\n", " ↵ ", "\r", " ↵ ").Replace(jsonValueText(tree, node))
			ui.RichText(func() {
				if kind == jsonString {
					ui.Spans([]ui.Span{{Text: `"`, Style: s.TextColor(tone())}})
				}
				ui.Spans(markedSpans(text, v.query.Peek(), tone(), app.Palette.Peek().AccentSoft))
				if kind == jsonString {
					ui.Spans([]ui.Span{{Text: `"`, Style: s.TextColor(tone())}})
				}
			}).Style(s.Font(themeMono()), s.FontSize(sz.Mono), s.Grow(1), s.MinWidth(0), s.SingleLine(true))
		} else {
			count := tree.counts[node]
			bracket := "{"
			if jsonKindOf(tree, node) == jsonArray {
				bracket = "["
			}
			ui.Text(bracket+itoa(count)+"}").Style(
				s.Font(themeMono()), s.FontSize(sz.Mono), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
			if count > 0 {
				start := tree.starts[node]
				end := min(tree.ends[node], start+160)
				if end > len(tree.text) {
					end = len(tree.text)
				}
				brief := strings.Join(strings.Fields(strings.ReplaceAll(tree.text[start:end], "\n", " ")), " ")
				if brief != "" {
					ui.Show(func() bool { v.rev.Get(); return !opened() }, func() {
						ui.Text(brief).Style(
							s.Font(themeMono()), s.FontSize(sz.Mono), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
						)
					}, func() {})
				}
			}
		}
	})
}

func (v *jsonView) onKey(k ui.KeyEvent) bool {
	if v.tree == nil {
		return false
	}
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
	to := func(i int) {
		if i < 0 {
			i = 0
		}
		if i >= len(nodes) {
			i = len(nodes) - 1
		}
		v.cursor = nodes[i]
		if v.list != nil {
			v.list.ScrollTo(i, s.Start)
		}
		v.bump()
	}
	switch k.Key {
	case ui.KeyDown:
		to(at + 1)
		return true
	case ui.KeyUp:
		if at < 0 {
			to(0)
		} else {
			to(at - 1)
		}
		return true
	case ui.KeyPageDown:
		to(at + 20)
		return true
	case ui.KeyPageUp:
		to(at - 20)
		return true
	case ui.KeyHome:
		to(0)
		return true
	case ui.KeyEnd:
		to(len(nodes) - 1)
		return true
	}
	if v.cursor < 0 {
		return false
	}
	switch k.Key {
	case ui.KeyEscape:
		v.cursor = -1
		v.bump()
		return true
	case ui.KeyEnter, ui.KeySpace:
		if jsonIsBranch(v.tree, v.cursor) {
			v.toggle(v.cursor)
		}
		return true
	case ui.KeyRight:
		if jsonIsBranch(v.tree, v.cursor) && v.cursor < len(v.open) && v.open[v.cursor] == 0 {
			v.toggle(v.cursor)
		}
		return true
	case ui.KeyLeft:
		if v.cursor < len(v.open) && v.open[v.cursor] != 0 {
			v.toggle(v.cursor)
			return true
		}
		parents := jsonParentsOf(v.tree, v.cursor)
		if len(parents) > 0 {
			p := parents[len(parents)-1]
			for i, n := range nodes {
				if n == p {
					to(i)
					break
				}
			}
		}
		return true
	}
	return false
}
