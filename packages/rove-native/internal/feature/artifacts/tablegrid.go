package artifacts

import (
	"slices"
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"rove-native/internal/editorui"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
)

const (
	tableRowHeight = 28
	tableCellChars = 200
)

func (v *tableView) renderGrid(tb *table) {
	app := v.app
	sz := kit.Type(app)
	cols := v.columns(tb)
	sortNow := v.settings.sort.Peek()
	first := v.first()
	mono := []s.Attr{s.Font(themeMono()), s.FontSize(sz.Mono), s.SingleLine(true)}

	defs := make([]ui.TableColumn, 0, len(cols.names)+1)
	numberWidth := 20 + float32(len(strconv.Itoa(tb.rows)))*cols.charPx
	defs = append(defs, ui.TableColumn{ID: "#", Width: numberWidth, Align: s.End, Frozen: true, RowHeader: true})
	for c, name := range cols.names {
		align := s.Start
		if cols.numeric[c] {
			align = s.End
		}
		defs = append(defs, ui.TableColumn{Title: name, ID: strconv.Itoa(c), Width: cols.lefts[c+1] - cols.lefts[c], Align: align})
	}

	cell := func(row, col int) {
		if col == 0 {
			ui.Text(itoa(row - first + 1)).Style(append(mono, s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))...)
			return
		}
		c := col - 1
		text := []rune(tableCellText(tb, row, c))
		if len(text) > tableCellChars {
			text = text[:tableCellChars]
		}
		shown := oneLine.Replace(string(text))
		justify := s.Start
		if cols.numeric[c] {
			justify = s.End
		}
		ui.Box().Style(
			s.Width(s.Fill), s.Height(s.Fill), s.Direction(s.Horizontal), s.Align(s.Center), s.Justify(justify), s.Overflow(s.Clip),
			s.Background(func() s.Color {
				if p := v.picked.Get(); p.valid && p.row == row && p.column == c {
					return app.Palette.Get().AccentSoft
				}
				return s.Transparent
			}),
		).OnClick(func() {
			if v.box.Valid() {
				v.box.Focus()
			}
			if p := v.picked.Peek(); p.valid && p.row == row && p.column == c {
				v.pick(tablePick{})
			} else {
				v.pick(tablePick{row: row, column: c, valid: true})
			}
		}).Children(func() {
			ui.DynamicOn(v.settings.query.Get, func(q string) {
				p := app.Palette.Peek()
				ui.RichText(func() {
					ui.Spans(markedSpans(shown, q, p.Ink, p.AccentSoft))
				}).Style(mono...)
			})
		})
	}

	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.MinWidth(0), s.BorderWidth(1, 0, 0, 0),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Focusable().Ref(&v.box).OnKey(v.onKey).Children(func() {
		grid := ui.Table(func() []int { v.rev.Get(); return v.rowIndexes(tb) },
			func(row int) int { return row }, defs, cell).
			RowHeight(tableRowHeight).Label(func() string { return tr("dataView.table") })
		grid.Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill))
		grid.Rows.RowStyle(s.Hover(s.Background(s.Palette.SurfacePressed)))
		v.scroll = keepScroll(v.key)
		grid.Rows.TrackScroll(v.scroll)
		grid.Rows.OnKey(v.onKey)
		grid.HeaderCell(func(head ui.Element, col int) {
			head.Style(s.Background(func() s.Color { return app.Palette.Get().Inset }))
			if col == 0 {
				return
			}
			c := col - 1
			ink := func() s.Color {
				if sortNow != nil && sortNow.Column == c {
					return app.Palette.Get().Accent
				}
				return app.Palette.Get().Ink
			}
			head.Style(s.Font(themeMono()), s.FontSize(sz.Mono), s.TextColor(ink), s.Cursor(s.CursorPointer)).
				Tooltip(cols.names[c]).
				PopoverMenuButton(func(m *ui.Menu) { v.columnMenu(m, c) })
			if sortNow != nil && sortNow.Column == c {
				arrow := "arrow-up"
				if sortNow.Down {
					arrow = "arrow-down"
				}
				head.Children(func() {
					icons.Icon(arrow).Style(s.Width(12), s.Height(12), s.NoShrink(true), s.TextColor(ink))
				})
			}
		})
		v.grid = grid
		ui.Show(func() bool { v.rev.Get(); return v.shownCount(tb) == 0 }, func() {
			ui.Box().Style(s.Position(s.Absolute), s.Left(0), s.Top(tableRowHeight)).Children(func() {
				editorui.PlaceholderLine(app, func() string {
					if strings.TrimSpace(v.settings.query.Get()) != "" {
						return tr("dataView.noHits")
					}
					return tr("dataView.noRows")
				})
			})
		}, func() {})
	})
}

func (v *tableView) onKey(k ui.KeyEvent) bool {
	if v.opened == nil || v.grid == nil {
		return false
	}
	tb := v.opened.table
	picked := v.picked.Peek()
	if k.Key == ui.KeyEscape {
		if !picked.valid {
			return false
		}
		v.pick(tablePick{})
		return true
	}
	rows := v.rowIndexes(tb)
	dr, dc := 0, 0
	switch k.Key {
	case ui.KeyUp:
		dr = -1
	case ui.KeyDown:
		dr = 1
	case ui.KeyLeft:
		dc = -1
	case ui.KeyRight:
		dc = 1
	case ui.KeyPageUp:
		dr = -20
	case ui.KeyPageDown:
		dr = 20
	case ui.KeyHome:
		dr = -len(rows)
	case ui.KeyEnd:
		dr = len(rows)
	default:
		return false
	}
	if len(rows) == 0 {
		return false
	}
	at, _ := v.grid.Rows.Visible()
	column := 0
	if i := slices.Index(rows, picked.row); picked.valid && i >= 0 {
		at = i + dr
		column = picked.column + dc
	}
	at = max(0, min(at, len(rows)-1))
	column = max(0, min(column, tb.columns-1))
	v.pick(tablePick{row: rows[at], column: column, valid: true})
	v.revealColumn(tb, column)
	v.grid.Rows.Reveal(at, 0, tableRowHeight)
	return true
}

// revealColumn scrolls sideways until column shows whole, as rove-web does;
// one wider than the view shows from its left edge.
func (v *tableView) revealColumn(tb *table, column int) {
	if v.scroll == nil {
		return
	}
	lefts := v.columns(tb).lefts
	left, right := lefts[column]-lefts[0], lefts[column+1]-lefts[0]
	view := lefts[len(lefts)-1] - lefts[0] - v.scroll.MaxX()
	x := v.scroll.X()
	switch {
	case left < x:
		x = left
	case right > x+view:
		x = min(left, right-view)
	default:
		return
	}
	v.scroll.ScrollTo(x, v.scroll.Y())
}
