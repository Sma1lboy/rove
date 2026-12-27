package artifacts

import (
	"fmt"
	"strconv"
	"strings"
	"sync"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/editorui"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type tablePick struct {
	row    int
	column int
	valid  bool
}

type tableSettings struct {
	query   *ui.Signal[string]
	filters *ui.Signal[[]tableFilter]
	sort    *ui.Signal[*tableSort]
	header  *ui.Signal[bool]
	delim   *ui.Signal[string]
	enc     *ui.Signal[string]
}

var tableSettingsCache sync.Map

func filtersEqual(a, b []tableFilter) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func settingsFor(app *state.App, taskID, path string) *tableSettings {
	key := fmt.Sprintf("%p\x00%s\x00%s", app, taskID, path)
	if v, ok := tableSettingsCache.Load(key); ok {
		return v.(*tableSettings)
	}
	st := &tableSettings{
		query:   ui.NewSignal(""),
		filters: ui.NewSignalFunc([]tableFilter(nil), filtersEqual),
		sort:    ui.NewSignalFunc[*tableSort](nil, func(a, b *tableSort) bool { return a == b }),
		header:  ui.NewSignal(true),
		delim:   ui.NewSignal("auto"),
		enc:     ui.NewSignal("auto"),
	}
	actual, _ := tableSettingsCache.LoadOrStore(key, st)
	return actual.(*tableSettings)
}

type openedTable struct {
	table    *table
	encoding string
}

type tableView struct {
	cells    map[int]ui.Element
	app      *state.App
	ctx      *ui.Context
	key      string
	path     string
	loader   *fileLoader
	settings *tableSettings

	rev    *ui.Signal[int]
	picked *ui.Signal[tablePick]

	paletteSeq int
	opened     *openedTable
	cols       *tableColumns
	colsFor    string
	ordered    []int
	orderSeq   int
	parseSeq   int
	alive      bool

	box  ui.Element
	grid *ui.TableElement[int, int]
}

func tableBody(app *state.App, ctx *ui.Context, taskID, path string) {
	v := &tableView{
		app: app, ctx: ctx, key: fileKey(taskID, path), path: path,
		settings: settingsFor(app, taskID, path),
		rev:      ui.NewSignal(0),
		picked:   ui.NewSignal(tablePick{}),
		alive:    true,
	}
	v.loader = newFileLoader(app, ctx, taskID, path)
	v.loader.onChange = v.bump
	v.loader.onParts = v.reparse
	ui.OnCleanup(func() { v.alive = false })
	st := v.settings
	ui.WatchFunc(st.enc.Get, func(_, _ string) { v.reparse(v.loader.parts) }, nil)
	ui.WatchFunc(st.delim.Get, func(_, _ string) { v.reparse(v.loader.parts) }, nil)
	ui.WatchFunc(st.header.Get, func(_, _ bool) { v.filtersChanged() }, nil)
	ui.WatchFunc(st.query.Get, func(_, _ string) { v.filtersChanged() }, nil)
	ui.WatchFunc(st.filters.Get, func(_, _ []tableFilter) { v.filtersChanged() }, nil)
	ui.WatchFunc(st.sort.Get, func(_, _ *tableSort) { v.filtersChanged() }, nil)
	ui.WatchFunc(app.Palettes.Get, func(_, _ theme.Palettes) {
		if v.alive {
			v.paletteSeq++
			v.bump()
		}
	}, nil)
	v.loader.start()
	v.render()
}

func (v *tableView) bump() { v.rev.Update(func(n int) int { return n + 1 }) }

func (v *tableView) reparse(parts *fileParts) {
	if parts == nil {
		return
	}
	enc := v.settings.enc.Peek()
	delim := v.settings.delim.Peek()
	v.parseSeq++
	seq := v.parseSeq
	path := v.path
	goAsync(func() {
		text, used := decodeBytes(parts.bytes, enc)
		var d byte
		if delim == "auto" || delim == "" {
			d = guessDelimiter(path, text)
		} else {
			d = delim[0]
		}
		tb := parseTable(text, d, -1)
		if !parts.whole {
			cut := tb.openQuoteRow >= 0 && tb.rows-tb.openQuoteRow < 200
			rows := tb.rows - 1
			if cut {
				rows = tb.openQuoteRow
				tb.openQuoteRow = -1
				tb.openQuoteCel = -1
			}
			tb.rows = max(rows, 1)
		}
		postToUI(v.app, func() {
			if !v.alive || seq != v.parseSeq {
				return
			}
			v.opened = &openedTable{table: tb, encoding: used}
			v.filtersChanged()
			v.bump()
		})
	})
}

func (v *tableView) ask() tableAsk {
	st := v.settings
	var f []tableFilter
	for _, one := range st.filters.Peek() {
		if filterOn(one) && one.Column < v.opened.table.columns {
			f = append(f, one)
		}
	}
	return tableAsk{query: st.query.Peek(), filters: f, sort: st.sort.Peek(), header: st.header.Peek()}
}

func (v *tableView) filtersChanged() {
	if v.opened == nil {
		return
	}
	ask := v.ask()
	v.orderSeq++
	if strings.TrimSpace(ask.query) == "" && len(ask.filters) == 0 && ask.sort == nil {
		v.ordered = nil
		v.bump()
		return
	}
	seq := v.orderSeq
	tb := v.opened.table
	goAsync(func() {
		order := tableOrder(tb, ask)
		postToUI(v.app, func() {
			if !v.alive || seq != v.orderSeq {
				return
			}
			v.ordered = order
			v.bump()
		})
	})
}

// first is the number of rows the header takes.
func (v *tableView) first() int {
	if v.settings.header.Peek() {
		return 1
	}
	return 0
}

func (v *tableView) rowIndexes(tb *table) []int {
	if v.ordered != nil {
		return v.ordered
	}
	first := v.first()
	out := make([]int, max(tb.rows-first, 0))
	for at := range out {
		out[at] = at + first
	}
	return out
}

func (v *tableView) shownCount(tb *table) int {
	if v.ordered != nil {
		return len(v.ordered)
	}
	return max(tb.rows-v.first(), 0)
}

func (v *tableView) columns(tb *table) *tableColumns {
	px := ui.Untrack(func() float32 { return monoPx(v.app) })
	key := fmt.Sprintf("%p|%v|%g|%s", tb, v.settings.header.Peek(), px, tr("dataView.column"))
	if key != v.colsFor {
		v.colsFor = key
		v.cols = tableColumnsFor(tb, v.settings.header.Peek(), func(n int) string {
			return fill(tr("dataView.column"), "n", strconv.Itoa(n))
		}, px)
	}
	return v.cols
}

func (v *tableView) render() {
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.MinWidth(0)).Children(func() {
		loadStates(v.app, v.loader, v.rev, "table", func() {
			ui.Show(func() bool { v.rev.Get(); return v.opened == nil }, func() {
				editorui.PendingRows(v.app, 8, 8, 12, 8, 12)
			}, func() {
				v.renderToolbar()
				v.renderFilters()
				v.renderBody()
			})
		})
	})
}

func (v *tableView) renderToolbar() {
	app := v.app
	sz := kit.Type(app)
	ui.Row().Style(s.Width(s.Fill), s.Padding(8, 12), s.Gap(8), s.Align(s.Center), s.NoShrink(true)).Children(func() {
		searchField(app, v.settings.query, "table-search", "dataView.search", nil)
		ui.Text(func() string {
			v.rev.Get()
			tb := v.opened.table
			total := max(tb.rows-v.first(), 0)
			narrowed := strings.TrimSpace(v.settings.query.Get()) != ""
			for _, f := range v.settings.filters.Get() {
				narrowed = narrowed || filterOn(f)
			}
			if narrowed {
				return fill(tr("dataView.rowsOf"), "shown", kit.Grouped(float64(v.shownCount(tb))), "total", kit.Grouped(float64(total)))
			}
			if total == 1 {
				return tr("dataView.rowsOne")
			}
			return fill(tr("dataView.rows"), "total", kit.Grouped(float64(total)))
		}).Style(s.FontSize(sz.Meta), s.NoShrink(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
		kit.IconButton(app, kit.IconButtonProps{Key: "table-options", Icon: "adjustments-horizontal", IconSize: 14, Label: func() string { return tr("dataView.options") }}).
			PopoverMenuButton(v.optionsMenu)
	})
}

func (v *tableView) renderBody() {
	app := v.app
	loadNotice(app, v.loader, v.rev, "dataView.partly", "table")
	ui.Show(func() bool { v.rev.Get(); return v.opened.table.openQuoteRow >= 0 }, func() {
		editorui.NoteLine(app, func() string {
			v.rev.Get()
			return fill(tr("dataView.openQuote"), "row", itoa(v.opened.table.openQuoteRow-v.first()+1))
		})
	}, func() {})
	ui.DynamicOn(func() string {
		v.rev.Get()
		tb := v.opened.table
		return fmt.Sprintf("%p|%v|%v|%d|%g", tb, v.settings.header.Get(), v.settings.sort.Get(), v.paletteSeq, monoPx(app))
	}, func(string) {
		tb := v.opened.table
		if tb.columns == 0 {
			v.grid = nil
			editorui.PlaceholderLine(app, func() string { return tr("dataView.empty") })
			return
		}
		v.renderGrid(tb)
		ui.DynamicOn(func() tablePick { v.rev.Get(); return v.picked.Get() }, func(picked tablePick) {
			if !picked.valid || picked.column >= tb.columns || picked.row >= tb.rows {
				return
			}
			cols := v.columns(tb)
			text := tableCellText(tb, picked.row, picked.column)
			valueStrip(app, v.ctx, stripProps{
				label: cols.names[picked.column] + " · " + fill(tr("dataView.row"), "row", itoa(picked.row-v.first()+1)),
				body:  &text,
				value: func() string { return text },
				close: func() { v.pick(tablePick{}) },
			})
		})
	})
}

func (v *tableView) pick(p tablePick) {
	v.picked.Set(p)
	v.bump()
}
