package artifacts

import (
	"fmt"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/editorui"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func themeMono() string { return theme.MonoFont }

type jsonRow struct {
	node  int
	depth int
}

type jsonOpen struct {
	version string
	open    []byte
}

// Folding is kept per file and version, so switching files and back keeps it.
var (
	keptOpen      = map[string]jsonOpen{}
	keptOpenOrder []string
)

type jsonView struct {
	app    *state.App
	ctx    *ui.Context
	key    string
	path   string
	loader *fileLoader

	rev   *ui.Signal[int]
	query *ui.Signal[string]

	tree       *jsonTree
	version    string
	open       []byte
	cursor     int
	hits       []int
	hitAt      int
	found      bool
	paletteSeq int
	seq        int
	alive      bool
	list       *ui.ListElement[jsonRow, int]
	box        ui.Element
}

func jsonBody(app *state.App, ctx *ui.Context, taskID, path string) {
	v := &jsonView{
		app: app, ctx: ctx, key: fileKey(taskID, path), path: path,
		rev:    ui.NewSignal(0),
		query:  ui.NewSignal(""),
		cursor: -1,
		alive:  true,
	}
	v.loader = newFileLoader(app, ctx, taskID, path)
	v.loader.onChange = v.bump
	v.loader.onParts = v.parse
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

func (v *jsonView) parse(parts *fileParts) {
	prev, prevOpen, path := v.tree, v.open, v.path
	version := parts.version + " " + itoa(len(parts.bytes))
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
		postToUI(v.app, func() {
			if !v.alive {
				return
			}
			kept, ok := keptOpen[v.key]
			switch {
			case prev != nil:
				v.open = carryOpen(prev, prevOpen, tree)
			case ok && kept.version == version && len(kept.open) == len(tree.kinds):
				v.open = append([]byte(nil), kept.open...)
			default:
				v.open = firstOpen(tree)
			}
			v.tree, v.version = tree, version
			v.cursor = -1
			v.found = false
			v.hits = nil
			v.hitAt = 0
			v.keep()
			v.runSearch()
			v.bump()
		})
	})
}

func (v *jsonView) keep() {
	remember(keptOpen, &keptOpenOrder, 20, v.key, jsonOpen{v.version, v.open})
}

func (v *jsonView) bump() { v.rev.Update(func(n int) int { return n + 1 }) }

func (v *jsonView) runSearch() {
	v.seq++
	if v.tree == nil {
		return
	}
	q := v.query.Peek()
	if strings.TrimSpace(q) == "" {
		v.hits = nil
		v.found = false
		v.hitAt = 0
		v.bump()
		return
	}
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
			v.reveal()
		})
	})
}

func (v *jsonView) rows() ([]int, []int) {
	if v.tree == nil {
		return nil, nil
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
	v.keep()
}

// reveal scrolls only as far as the cursor's row needs.
func (v *jsonView) reveal() {
	if v.list == nil || v.cursor < 0 {
		return
	}
	nodes, _ := v.rows()
	for i, n := range nodes {
		if n == v.cursor {
			v.list.Reveal(i, 0, jsonRowHeight)
			return
		}
	}
}

func (v *jsonView) toggle(node int) {
	if v.tree == nil || node >= len(v.open) || !jsonIsBranch(v.tree, node) {
		return
	}
	v.open[node] ^= 1
	v.keep()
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
	v.keep()
	v.bump()
}

func (v *jsonView) step(by int) {
	if len(v.hits) == 0 {
		return
	}
	v.hitAt = (v.hitAt + by + len(v.hits)) % len(v.hits)
	v.show(v.hits[v.hitAt])
	v.bump()
	v.reveal()
}

func (v *jsonView) render() {
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.MinWidth(0)).Children(func() {
		loadStates(v.app, v.loader, v.rev, "json", func() {
			ui.Show(func() bool { v.rev.Get(); return v.tree == nil }, func() {
				editorui.PendingRows(v.app, 8, 8, 12, 8, 12)
			}, func() {
				v.renderToolbar()
				v.renderBody()
			})
		})
	})
}

func (v *jsonView) renderToolbar() {
	app := v.app
	sz := kit.Type(app)
	ui.Row().Style(s.Width(s.Fill), s.Padding(8, 12), s.Gap(8), s.Align(s.Center), s.NoShrink(true)).Children(func() {
		searchField(app, v.query, "json-search", "dataView.searchTree", func(shift bool) bool {
			if shift {
				v.step(-1)
			} else {
				v.step(1)
			}
			return true
		})
		ui.Show(func() bool { v.rev.Get(); return v.found && strings.TrimSpace(v.query.Get()) != "" }, func() {
			ui.Text(func() string {
				v.rev.Get()
				if len(v.hits) == 0 {
					return tr("dataView.noHits")
				}
				suffix := ""
				if len(v.hits) >= maxJSONHits {
					suffix = "+"
				}
				return kit.Grouped(float64(v.hitAt+1)) + " / " + kit.Grouped(float64(len(v.hits))) + suffix
			}).Style(s.FontSize(sz.Meta), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
		}, func() {})
		ui.Row().Style(s.NoShrink(true)).Children(func() {
			ui.Show(func() bool { v.rev.Get(); return v.found && len(v.hits) > 1 }, func() {
				kit.IconButton(app, kit.IconButtonProps{Key: "json-prev", Icon: "chevron-up", IconSize: 14, Label: func() string { return tr("dataView.previous") }, OnClick: func() { v.step(-1) }})
				kit.IconButton(app, kit.IconButtonProps{Key: "json-next", Icon: "chevron-down", IconSize: 14, Label: func() string { return tr("dataView.next") }, OnClick: func() { v.step(1) }})
			}, func() {})
			kit.IconButton(app, kit.IconButtonProps{Key: "json-open-all", Icon: "expand", IconSize: 14, Label: func() string { return tr("dataView.openAll") }, OnClick: func() { v.setAll(true) }})
			kit.IconButton(app, kit.IconButtonProps{Key: "json-close-all", Icon: "collapse", IconSize: 14, Label: func() string { return tr("dataView.closeAll") }, OnClick: func() { v.setAll(false) }})
		})
	})
}

func (v *jsonView) renderBody() {
	app := v.app
	loadNotice(app, v.loader, v.rev, "dataView.partly", "json")
	ui.DynamicOn(func() string {
		v.rev.Get()
		return fmt.Sprintf("%p|%d|%d", v.tree, len(v.tree.kinds), v.paletteSeq)
	}, func(string) {
		tree := v.tree
		if tree.fault != nil && len(tree.kinds) > 0 {
			editorui.NoteLine(app, func() string {
				line, col := jsonPlaceOf(tree.text, tree.fault.at)
				return fill(tr("dataView.fault"),
					"line", itoa(line), "column", itoa(col),
					"problem", tr("dataView.problem."+tree.fault.problem))
			})
		}
		if tree.brokenLines > 0 {
			editorui.NoteLine(app, func() string {
				if tree.brokenLines == 1 {
					return tr("dataView.brokenLinesOne")
				}
				return fill(tr("dataView.brokenLines"), "count", kit.Grouped(float64(tree.brokenLines)))
			})
		}
		if len(tree.kinds) == 0 {
			editorui.PlaceholderLine(app, func() string {
				if strings.TrimSpace(tree.text) == "" {
					return tr("dataView.empty")
				}
				line, col := 1, 1
				if tree.fault != nil {
					line, col = jsonPlaceOf(tree.text, tree.fault.at)
				}
				return fill(tr("dataView.notJson"), "line", itoa(line), "column", itoa(col))
			})
			return
		}
		v.renderTree(tree)
		ui.DynamicOn(func() int { v.rev.Get(); return v.cursor }, func(picked int) {
			if picked < 0 || picked >= len(tree.kinds) {
				return
			}
			full := jsonFullValue(tree, picked)
			body := &full
			if jsonIsBranch(tree, picked) {
				body = nil
			}
			valueStrip(app, v.ctx, stripProps{
				label:    jsonPathOf(tree, picked),
				body:     body,
				value:    func() string { return jsonFullValue(tree, picked) },
				copyPath: true,
				close:    func() { v.cursor = -1; v.bump() },
			})
		})
	})
}
