package artifacts

import (
	"fmt"
	"strconv"
	"strings"
	"sync"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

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
	app      *state.App
	ctx      *ui.Context
	taskID   string
	path     string
	loader   *fileLoader
	settings *tableSettings

	rev     *ui.Signal[int]
	picked  *ui.Signal[tablePick]
	optsOn  *ui.Signal[bool]
	menuCol map[int]*ui.Signal[bool]
	opOn    map[int]*ui.Signal[bool]

	paletteSeq int
	opened     *openedTable
	parsedKey  string
	ordered    []int
	orderSeq   int
	parseSeq   int
	orderErr   string
	alive      bool
}

func tableBody(app *state.App, ctx *ui.Context, taskID, path string) {
	v := &tableView{
		app: app, ctx: ctx, taskID: taskID, path: path,
		settings: settingsFor(app, taskID, path),
		rev:      ui.NewSignal(0),
		picked:   ui.NewSignal(tablePick{}),
		optsOn:   ui.NewSignal(false),
		menuCol:  map[int]*ui.Signal[bool]{},
		opOn:     map[int]*ui.Signal[bool]{},
		alive:    true,
	}
	v.loader = newFileLoader(app, ctx, taskID, path)
	v.loader.onChange = v.bump
	v.loader.onParts = func(parts *fileParts) {
		if v.parsedKey == fmt.Sprintf("%s|%d", parts.version, len(parts.bytes)) && v.opened != nil {
			v.filtersChanged()
			return
		}
		v.reparse(parts)
	}
	ui.OnCleanup(func() { v.alive = false })
	st := v.settings
	ui.WatchFunc(st.enc.Get, func(_, _ string) { v.reparse(v.loader.parts) }, nil)
	ui.WatchFunc(st.delim.Get, func(_, _ string) { v.reparse(v.loader.parts) }, nil)
	ui.WatchFunc(st.header.Get, func(_, _ bool) { v.reparse(v.loader.parts) }, nil)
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
	st := v.settings
	enc := st.enc.Peek()
	delim := st.delim.Peek()
	key := fmt.Sprintf("%s|%d|%s|%s", parts.version, len(parts.bytes), enc, delim)
	v.parsedKey = key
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
			if rows < 1 {
				rows = 1
			}
			tb.rows = rows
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
		if filterOn(one) {
			f = append(f, one)
		}
	}
	return tableAsk{
		query:   st.query.Peek(),
		filters: f,
		sort:    st.sort.Peek(),
		header:  st.header.Peek(),
	}
}

func (v *tableView) filtersChanged() {
	if v.opened == nil || v.opened.table == nil {
		return
	}
	ask := v.ask()
	plain := strings.TrimSpace(ask.query) == "" && len(ask.filters) == 0 && ask.sort == nil
	v.orderErr = ""
	if plain {
		v.ordered = nil
		v.orderSeq++
		v.bump()
		return
	}
	v.orderSeq++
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

func (v *tableView) openColumnMenu(col int) {
	sig := v.menuCol[col]
	if sig == nil {
		sig = ui.NewSignal(false)
		v.menuCol[col] = sig
	}
	for c, other := range v.menuCol {
		if c != col && other.Peek() {
			other.Set(false)
		}
	}
	sig.Set(!sig.Peek())
}

func (v *tableView) rowIndexes(tb *table) []int {
	first := 0
	if v.settings.header.Peek() {
		first = 1
	}
	if v.ordered != nil {
		return v.ordered
	}
	total := tb.rows - first
	if total < 0 {
		total = 0
	}
	out := make([]int, 0, total)
	for at := range total {
		out = append(out, at+first)
	}
	return out
}

func (v *tableView) shownCount(tb *table) int {
	if v.ordered != nil {
		return len(v.ordered)
	}
	first := 0
	if v.settings.header.Peek() {
		first = 1
	}
	if tb.rows-first < 0 {
		return 0
	}
	return tb.rows - first
}

func (v *tableView) render() {
	app := v.app
	sz := kit.Type(app)
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.MinWidth(0)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Height(38), s.Padding(0, 12), s.Gap(8), s.Align(s.Center)).Children(func() {
			searchField(app, v.settings.query, "table-search", "dataView.search", "dataView.search", nil).
				Style(s.Grow(1), s.MinWidth(0), s.Height(28), s.Padding(4, 10, 4, 30), s.Radius(8),
					s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
					s.Background(s.Transparent), s.FontSize(sz.Meta),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
					s.FocusWithin(s.BorderColor(s.Palette.Accent)))
			ui.Text(func() string {
				v.rev.Get()
				if v.opened == nil {
					return ""
				}
				tb := v.opened.table
				first := 0
				if v.settings.header.Get() {
					first = 1
				}
				total := max(tb.rows-first, 0)
				narrowed := strings.TrimSpace(v.settings.query.Get()) != "" || len(v.settings.filters.Get()) > 0
				if narrowed {
					return fill(tr("dataView.rowsOf"), "shown", itoa(v.shownCount(tb)), "total", itoa(total))
				}
				if total == 1 {
					return tr("dataView.rowsOne")
				}
				return fill(tr("dataView.rows"), "total", itoa(total))
			}).Style(s.FontSize(sz.Meta), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
			anchor := ui.ButtonBase().Key("table-options").Role(ui.RoleButton).
				Label(func() string { return tr("dataView.options") }).
				Tooltip(func() string { return tr("dataView.options") }).
				OnClick(func() { v.optsOn.Set(!v.optsOn.Peek()) }).
				Style(s.Width(28), s.Height(28), s.Radius(8), s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
					s.Hover(s.Background(s.Palette.SurfacePressed)))
			anchor.Children(func() {
				iconBtnContent(app, "adjustments-horizontal")
			})
			ui.Popover(anchor, v.optsOn, func(panel ui.Element) {
				v.optionsPanel(panel)
			}, ui.Placement{Side: ui.SideBottom, Align: s.End, Offset: 4})
		})
		v.filtersRow()
		ui.Box().Style(s.Width(s.Fill), s.Height(1), s.NoShrink(true),
			s.Background(func() s.Color { return app.Palette.Get().Line }))
		ui.Show(func() bool { v.rev.Get(); return v.loader.loading && v.loader.parts == nil }, func() {
			ui.Show(func() bool {
				v.rev.Get()
				return v.loader.progressRead > 0 && v.loader.progressRead < v.loader.progressTotal
			}, func() {
				noteLine(app, func() string {
					return fill(tr("dataView.reading"), "read", sizeText(v.loader.progressRead), "total", sizeText(v.loader.progressTotal))
				})
			}, func() {})
			pendingRows(app, 8, 8, 12, 8, 12)
		}, func() {
			ui.Show(func() bool { v.rev.Get(); return v.loader.errTxt != "" && v.loader.parts == nil }, func() {
				errorRow(app, func() string { return v.loader.errTxt }, func() { v.loader.retry() }, "table-retry", 10, 12, 10, 12)
			}, func() {
				v.renderBody()
			})
		})
	})
}

func iconBtnContent(app *state.App, name string) {
	iconsIcon(name, 14, func() s.Color { return app.Palette.Get().Muted })
}

func (v *tableView) filtersRow() {
	app := v.app
	sz := kit.Type(app)
	ui.Show(func() bool { v.rev.Get(); return len(v.settings.filters.Get()) > 0 }, func() {
		ui.Column().Style(s.Width(s.Fill), s.Gap(4), s.Padding(0, 12, 4, 12)).Children(func() {
			for i := range v.settings.filters.Get() {
				idx := i
				ui.DynamicOn(func() string {
					v.rev.Get()
					fs := v.settings.filters.Get()
					op := ""
					if idx < len(fs) {
						op = fs[idx].Op
					}
					return fmt.Sprintf("%d|%d|%s", idx, len(fs), op)
				}, func(_ string) {
					fs := v.settings.filters.Get()
					if idx >= len(fs) {
						return
					}
					f := fs[idx]
					names := v.columnNames()
					colName := names[f.Column]
					ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
						ui.Text(colName).Tooltip(colName).Style(
							s.Font(themeMono()), s.FontSize(sz.Mono), s.MaxWidth(s.Percent(35)), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						)
						opAnchor := ui.Button(func() string { return tr("dataView.op." + f.Op) }).
							Key("table-filter-op:" + strconv.Itoa(idx)).
							Tooltip(func() string { return tr("dataView.condition") }).
							OnClick(func() {
								sig := v.opOn[idx]
								if sig == nil {
									sig = ui.NewSignal(false)
									v.opOn[idx] = sig
								}
								sig.Set(!sig.Peek())
							}).Style(buttonStyle(app, 24)...)
						ui.Popover(opAnchor, v.opSignal(idx), func(panel ui.Element) {
							panel.Style(s.Padding(4), s.Radius(8), s.MinWidth(140)).Children(func() {
								for _, op := range filterOps {
									opName := op
									ui.Button(func() string {
										label := tr("dataView.op." + opName)
										if opName == f.Op {
											return "✓ " + label
										}
										return label
									}).OnClick(func() {
										v.opSignal(idx).Set(false)
										fs := append([]tableFilter(nil), v.settings.filters.Peek()...)
										if idx < len(fs) {
											fs[idx].Op = opName
											v.settings.filters.Set(fs)
										}
									}).Style(menuButtonStyle(app)...)
								}
							})
						}, ui.Placement{Side: ui.SideBottom, Align: s.Start, Offset: 4})
						if f.Op != "empty" && f.Op != "filled" {
							val := f.Value
							sig := ui.NewSignal(val)
							input := ui.TextInput(sig).
								Placeholder(func() string { return tr("dataView.value") }).
								Label(func() string { return fill(tr("dataView.filterValue"), "column", colName) }).
								Key("table-filter-value:"+strconv.Itoa(idx)).
								Style(s.Grow(1), s.MinWidth(0), s.Height(26), s.Padding(2, 8), s.Radius(6),
									s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
									s.Background(s.Transparent), s.FontSize(sz.Meta),
									s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
									s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }))
							input.OnChange(func() {
								fs := append([]tableFilter(nil), v.settings.filters.Peek()...)
								if idx < len(fs) {
									fs[idx].Value = sig.Peek()
									v.settings.filters.Set(fs)
								}
							})
						} else {
							ui.Box().Style(s.Grow(1))
						}
						kit.IconButton(app, kit.IconButtonProps{Key: "table-filter-remove:" + strconv.Itoa(idx), Icon: "close", IconSize: 14, Label: func() string { return tr("dataView.removeFilter") }, OnClick: func() {
							fs := append([]tableFilter(nil), v.settings.filters.Peek()...)
							if idx < len(fs) {
								fs = append(fs[:idx], fs[idx+1:]...)
								v.settings.filters.Set(fs)
							}
						}})
					})
				})
			}
		})
	}, func() {})
}

func (v *tableView) opSignal(idx int) *ui.Signal[bool] {
	sig := v.opOn[idx]
	if sig == nil {
		sig = ui.NewSignal(false)
		v.opOn[idx] = sig
	}
	return sig
}

func (v *tableView) columnNames() []string {
	if v.opened == nil || v.opened.table == nil {
		return nil
	}
	charPx := monoPx(v.app)
	cols := tableColumnsFor(v.opened.table, v.settings.header.Peek(), func(n int) string {
		return fill(tr("dataView.column"), "n", strconv.Itoa(n))
	}, charPx)
	return cols.names
}

func (v *tableView) optionsPanel(panel ui.Element) {
	app := v.app
	sz := kit.Type(app)
	panel.Style(s.Padding(6), s.Radius(10), s.MinWidth(220), s.MaxWidth(300)).Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
			header := v.settings.header.Peek()
			label := trPeek("dataView.header")
			if header {
				label = "✓ " + label
			}
			ui.Button(label).OnClick(func() {
				v.settings.header.Set(!v.settings.header.Peek())
				v.optsOn.Set(false)
			}).Style(menuButtonStyle(app)...)
			ui.Box().Style(s.Width(s.Fill), s.Height(1), s.Background(func() s.Color { return app.Palette.Get().Line }))
			ui.Text(func() string { return tr("dataView.delimiterLabel") }).Style(
				s.FontSize(sz.Meta), s.Padding(4, 8), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
			foundDelim := ","
			if v.opened != nil && v.opened.table != nil {
				foundDelim = string(v.opened.table.delimiter)
			}
			curDelim := v.settings.delim.Peek()
			delimChoices := []string{"auto", ",", "\t", ";", "|"}
			for _, choice := range delimChoices {
				value := choice
				ui.Button(func() string {
					name := tr("dataView.delimiter." + delimiterKey(value[0]))
					if value == "auto" {
						name = fill(tr("dataView.auto"), "found", tr("dataView.delimiter."+delimiterKey(foundDelim[0])))
					}
					if value == curDelim {
						return "✓ " + name
					}
					return name
				}).OnClick(func() {
					v.settings.delim.Set(value)
					v.optsOn.Set(false)
				}).Style(menuButtonStyle(app)...)
			}
			ui.Box().Style(s.Width(s.Fill), s.Height(1), s.Background(func() s.Color { return app.Palette.Get().Line }))
			ui.Text(func() string { return tr("dataView.encoding") }).Style(
				s.FontSize(sz.Meta), s.Padding(4, 8), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
			curEnc := v.settings.enc.Peek()
			foundEnc := "utf-8"
			if v.opened != nil && v.opened.encoding != "" {
				foundEnc = v.opened.encoding
			}
			for _, choice := range append([]string{"auto"}, encodings...) {
				value := choice
				ui.Button(func() string {
					name := encodingNames[value]
					if value == "auto" {
						name = fill(tr("dataView.auto"), "found", encodingNames[foundEnc])
					}
					if value == curEnc {
						return "✓ " + name
					}
					return name
				}).OnClick(func() {
					v.settings.enc.Set(value)
					v.optsOn.Set(false)
				}).Style(menuButtonStyle(app)...)
			}
		})
	})
}

func menuButtonStyle(app *state.App) []s.Attr {
	_ = app
	sz := kit.Type(app)
	return []s.Attr{
		s.Width(s.Fill), s.Height(26), s.Padding(0, 8), s.Radius(6), s.NoShrink(true),
		s.FontSize(sz.Meta), s.Direction(s.Horizontal), s.Align(s.Center), s.Justify(s.Start),
		s.Background(s.Transparent), s.BorderWidth(0), s.Cursor(s.CursorPointer),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		s.Hover(s.Background(s.Palette.SurfacePressed)),
	}
}

func (v *tableView) renderBody() {
	app := v.app
	sz := kit.Type(app)
	ui.Show(func() bool { v.rev.Get(); return v.loader.stale }, func() {
		noteLine(app, func() string { return tr("artifact.stale") })
	}, func() {})
	ui.Show(func() bool { v.rev.Get(); return v.loader.errTxt != "" }, func() {
		errorRow(app, func() string { return v.loader.errTxt }, func() { v.loader.retry() }, "table-retry", 8, 12, 4, 12)
	}, func() {})
	ui.Show(func() bool { v.rev.Get(); return v.loader.parts != nil && !v.loader.parts.whole }, func() {
		ui.Row().Style(s.Width(s.Fill), s.Padding(0, 12, 4, 12), s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
			ui.Text(func() string {
				v.rev.Get()
				p := v.loader.parts
				if p == nil {
					return ""
				}
				return fill(tr("dataView.partly"), "shown", sizeText(int64(len(p.bytes))), "size", sizeText(p.size))
			}).Style(s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
			ui.Show(func() bool {
				v.rev.Get()
				return v.loader.parts != nil && int64(len(v.loader.parts.bytes)) < mostBytes
			}, func() {
				ui.Button(func() string {
					if v.rev.Get(); v.loader.progressRead > 0 && v.loader.progressRead < v.loader.progressTotal {
						return fill(tr("dataView.reading"), "read", sizeText(v.loader.progressRead), "total", sizeText(v.loader.progressTotal))
					}
					return tr("dataView.readAll")
				}).Key("table-read-more").OnClick(func() { v.loader.readMore() }).
					Style(linkButtonStyle(app, sz)...)
			}, func() {})
		})
	}, func() {})
	ui.DynamicOn(func() string {
		v.rev.Get()
		if v.opened == nil || v.opened.table == nil {
			return ""
		}
		return fmt.Sprintf("%p|%s|%d", v.opened.table, v.opened.encoding, len(v.opened.table.starts))
	}, func(key string) {
		if key == "" || v.opened == nil || v.opened.table == nil {
			pendingRows(app, 8, 8, 12, 8, 12)
			return
		}
		tb := v.opened.table
		ui.Show(func() bool { v.rev.Get(); return v.opened.table != nil && v.opened.table.openQuoteRow >= 0 }, func() {
			first := 0
			if v.settings.header.Peek() {
				first = 1
			}
			noteLine(app, func() string {
				v.rev.Get()
				return fill(tr("dataView.openQuote"), "row", itoa(tb.openQuoteRow-first+1))
			})
		}, func() {})
		ui.Show(func() bool { v.rev.Get(); return tb.columns == 0 }, func() {
			placeholderLine(app, func() string { return tr("dataView.empty") })
		}, func() {
			v.renderTable(tb)
		})
		ui.DynamicOn(func() tablePick { v.rev.Get(); return v.picked.Get() }, func(picked tablePick) {
			if !picked.valid || v.opened == nil || v.opened.table == nil || picked.column >= v.opened.table.columns {
				return
			}
			tb := v.opened.table
			cols := v.columnsFor(tb)
			first := 0
			if v.settings.header.Peek() {
				first = 1
			}
			name := ""
			if picked.column < len(cols.names) {
				name = cols.names[picked.column]
			}
			valueStrip(app, v.ctx,
				func() string {
					return name + " · " + fill(tr("dataView.row"), "row", itoa(picked.row-first+1))
				},
				func() string { return tableCellText(tb, picked.row, picked.column) },
				false,
				func() {
					v.picked.Set(tablePick{})
					v.bump()
				},
			)
		})
	})
}

func (v *tableView) columnsFor(tb *table) *tableColumns {
	charPx := monoPx(v.app)
	return tableColumnsFor(tb, v.settings.header.Peek(), func(n int) string {
		return fill(tr("dataView.column"), "n", strconv.Itoa(n))
	}, charPx)
}

func (v *tableView) renderTable(tb *table) {
	app := v.app
	sz := kit.Type(app)
	cols := v.columnsFor(tb)
	header := v.settings.header.Peek()
	first := 0
	if header {
		first = 1
	}
	_ = cols
	_ = header
	ui.DynamicOn(func() string {
		v.rev.Get()
		if v.opened == nil || v.opened.table == nil {
			return ""
		}
		cur := v.opened.table
		cs := v.columnsFor(cur)
		return fmt.Sprintf("%p|%v|%d|%v|%d|%d", cur, v.settings.header.Get(), len(cs.names), v.settings.sort.Get(), cur.columns, v.paletteSeq)
	}, func(_ string) {
		if v.opened == nil || v.opened.table == nil {
			return
		}
		tb = v.opened.table
		cols := v.columnsFor(tb)
		sortNow := v.settings.sort.Peek()
		header := v.settings.header.Peek()
		first = 0
		if header {
			first = 1
		}
		{
			tableCols := make([]ui.TableColumn, 0, len(cols.names)+1)
			numWidth := float32(28 + len(strconv.Itoa(tb.rows))*int(cols.charPx))
			tableCols = append(tableCols, ui.TableColumn{Title: "", ID: "#", Width: numWidth, Frozen: true, RowHeader: true})
			for c, name := range cols.names {
				title := name
				if sortNow != nil && sortNow.Column == c {
					if sortNow.Down {
						title += " ↓"
					} else {
						title += " ↑"
					}
				}
				align := s.Start
				if cols.numeric[c] {
					align = s.End
				}
				tableCols = append(tableCols, ui.TableColumn{
					Title: title, ID: strconv.Itoa(c), Width: cols.lefts[c+1] - cols.lefts[c], Align: align,
				})
			}
			tbEl := ui.Table(func() []int {
				v.rev.Get()
				return v.rowIndexes(tb)
			}, func(row int) int { return row }, tableCols, func(row int, col int) {
				if col == 0 {
					ui.Text(func() string { return itoa(row - first + 1) }).Style(
						s.Font(themeMono()), s.FontSize(sz.Mono), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
					return
				}
				c := col - 1
				picked := func() bool {
					p := v.picked.Get()
					return p.valid && p.row == row && p.column == c
				}
				text := strings.NewReplacer("\r\n", " ↵ ", "\n", " ↵ ", "\r", " ↵ ").Replace(tableCellText(tb, row, c))
				if len(text) > 600 {
					text = text[:600]
				}
				cell := ui.Box().Style(
					s.Width(s.Fill), s.Height(s.Fill), s.Direction(s.Horizontal), s.Align(s.Center), s.Overflow(s.Clip),
					s.Justify(func() s.Alignment {
						if cols.numeric[c] {
							return s.End
						}
						return s.Start
					}),
					s.Background(func() s.Color {
						if picked() {
							return app.Palette.Get().AccentSoft
						}
						return s.Transparent
					}),
				).OnClick(func() {
					cur := v.picked.Peek()
					if cur.valid && cur.row == row && cur.column == c {
						v.picked.Set(tablePick{})
					} else {
						v.picked.Set(tablePick{row: row, column: c, valid: true})
					}
					v.bump()
				})
				cell.Children(func() {
					ui.RichText(func() {
						ui.Spans(markedSpans(text, v.settings.query.Peek(), app.Palette.Peek().Ink, app.Palette.Peek().AccentSoft))
					}).Style(s.Font(themeMono()), s.FontSize(sz.Mono), s.SingleLine(true))
				})
			}).RowHeight(28).Label(func() string { return tr("dataView.table") }).
				Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill))
			tbEl.HeaderCell(func(cell ui.Element, col int) {
				if col == 0 {
					return
				}
				c := col - 1
				sig := v.menuCol[c]
				if sig == nil {
					sig = ui.NewSignal(false)
					v.menuCol[c] = sig
				}
				cell.OnClick(func() { v.openColumnMenu(c) })
				ui.Popover(cell, sig, func(panel ui.Element) {
					panel.Style(s.Padding(4), s.Radius(8), s.MinWidth(160)).Children(func() {
						v.columnMenuPanel(panel, c)
					})
				}, ui.Placement{Side: ui.SideBottom, Align: s.Start, Offset: 2})
			})
			ui.Show(func() bool { v.rev.Get(); return v.shownCount(tb) == 0 }, func() {
				placeholderLine(app, func() string {
					if strings.TrimSpace(v.settings.query.Peek()) != "" {
						return tr("dataView.noHits")
					}
					return tr("dataView.noRows")
				})
			}, func() {})
		}
	})
}

func (v *tableView) columnMenuPanel(panel ui.Element, col int) {
	app := v.app
	sortNow := v.settings.sort.Peek()
	setSort := func(next *tableSort) {
		sig := v.menuCol[col]
		if sig != nil {
			sig.Set(false)
		}
		v.picked.Set(tablePick{})
		v.settings.sort.Set(next)
	}
	checked := func(cond bool, label string) string {
		if cond {
			return "✓ " + label
		}
		return label
	}
	ui.Button(checked(sortNow != nil && sortNow.Column == col && !sortNow.Down, trPeek("dataView.sortUp"))).
		OnClick(func() { setSort(&tableSort{Column: col, Down: false}) }).Style(menuButtonStyle(app)...)
	ui.Button(checked(sortNow != nil && sortNow.Column == col && sortNow.Down, trPeek("dataView.sortDown"))).
		OnClick(func() { setSort(&tableSort{Column: col, Down: true}) }).Style(menuButtonStyle(app)...)
	ui.Button(checked(sortNow == nil, trPeek("dataView.sortNone"))).
		OnClick(func() { setSort(nil) }).Style(menuButtonStyle(app)...)
	ui.Button(trPeek("dataView.filterColumn")).OnClick(func() {
		sig := v.menuCol[col]
		if sig != nil {
			sig.Set(false)
		}
		fs := append([]tableFilter(nil), v.settings.filters.Peek()...)
		fs = append(fs, tableFilter{Column: col, Op: "contains"})
		v.settings.filters.Set(fs)
	}).Style(menuButtonStyle(app)...)
}
