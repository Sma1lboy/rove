package artifacts

import (
	"slices"
	"strconv"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/editorui"
	"rove-native/internal/kit"
)

func (v *tableView) columnMenu(m *ui.Menu, col int) {
	sortNow := v.settings.sort.Peek()
	setSort := func(next *tableSort) {
		v.picked.Set(tablePick{})
		v.settings.sort.Set(next)
	}
	on := sortNow != nil && sortNow.Column == col
	m.Item(tr("dataView.sortUp")).Checked(on && !sortNow.Down).
		OnClick(func() { setSort(&tableSort{Column: col}) })
	m.Item(tr("dataView.sortDown")).Checked(on && sortNow.Down).
		OnClick(func() { setSort(&tableSort{Column: col, Down: true}) })
	m.Item(tr("dataView.sortNone")).Checked(sortNow == nil).OnClick(func() { setSort(nil) })
	m.Separator()
	m.Item(tr("dataView.filterColumn")).OnClick(func() {
		v.settings.filters.Set(append(slices.Clone(v.settings.filters.Peek()), tableFilter{Column: col, Op: "contains"}))
	})
}

func (v *tableView) optionsMenu(m *ui.Menu) {
	st := v.settings
	header := st.header.Peek()
	m.Item(tr("dataView.header")).Checked(header).OnClick(func() {
		v.picked.Set(tablePick{})
		st.header.Set(!header)
	})
	m.Separator()
	delimiter := func(d byte) string { return tr("dataView.delimiter." + delimiterKey(d)) }
	m.Submenu(tr("dataView.delimiterLabel"), func(m *ui.Menu) {
		current := st.delim.Peek()
		m.Item(fill(tr("dataView.auto"), "found", delimiter(v.opened.table.delimiter))).
			Radio(current == "auto").OnClick(func() { st.delim.Set("auto") })
		for _, d := range delimiters {
			value := string(d)
			m.Item(delimiter(d)).Radio(current == value).OnClick(func() { st.delim.Set(value) })
		}
	})
	m.Submenu(tr("dataView.encoding"), func(m *ui.Menu) {
		current := st.enc.Peek()
		m.Item(fill(tr("dataView.auto"), "found", encodingNames[v.opened.encoding])).
			Radio(current == "auto").OnClick(func() { st.enc.Set("auto") })
		for _, value := range encodings {
			m.Item(encodingNames[value]).Radio(current == value).OnClick(func() { st.enc.Set(value) })
		}
	})
}

func (v *tableView) renderFilters() {
	// Rebuilt as filters come and go or change condition, not while a value is typed.
	ui.DynamicOn(func() string {
		v.rev.Get()
		key := strconv.Itoa(v.paletteSeq)
		for _, f := range v.settings.filters.Get() {
			key += "|" + strconv.Itoa(f.Column) + ":" + f.Op
		}
		return key
	}, func(string) {
		for i := range v.settings.filters.Peek() {
			v.renderFilter(i)
		}
	})
}

func (v *tableView) renderFilter(idx int) {
	app := v.app
	sz := kit.Type(app)
	f := v.settings.filters.Peek()[idx]
	name := ""
	if names := v.columns(v.opened.table).names; f.Column < len(names) {
		name = names[f.Column]
	}
	put := func(change func(*tableFilter)) {
		next := slices.Clone(v.settings.filters.Peek())
		if idx < len(next) {
			change(&next[idx])
			v.settings.filters.Set(next)
		}
	}
	ui.Row().Style(s.Width(s.Fill), s.Padding(0, 12, 8, 12), s.Gap(8), s.Align(s.Center), s.NoShrink(true)).Children(func() {
		ui.Text(name).Tooltip(name).Style(
			s.Font(themeMono()), s.FontSize(sz.Mono), s.MaxWidth(s.Percent(40)), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		op := ui.NewSignal(f.Op)
		ui.WatchFunc(op.Get, func(_, next string) { put(func(f *tableFilter) { f.Op = next }) }, nil)
		ui.SelectNamed(op, filterOps, func(value string) string { return tr("dataView.op." + value) }).
			Label(func() string { return tr("dataView.condition") }).
			Key("table-filter-op:"+strconv.Itoa(idx)).
			Style(s.Height(28), s.NoShrink(true), s.FontSize(sz.Meta))
		if f.Op == "empty" || f.Op == "filled" {
			ui.Box().Style(s.Grow(1))
		} else {
			value := ui.NewSignal(f.Value)
			input := ui.TextInput(value).
				Placeholder(func() string { return tr("dataView.value") }).
				Label(func() string { return fill(tr("dataView.filterValue"), "column", name) }).
				Key("table-filter-value:" + strconv.Itoa(idx))
			input.Style(editorui.InputStyle(app, sz)...)
			input.Style(s.Grow(1), s.MinWidth(0), s.Height(28), s.Padding(4, 12))
			input.OnChange(func() { put(func(f *tableFilter) { f.Value = value.Peek() }) })
			if f.Value == "" {
				input.AutoFocus()
			}
		}
		kit.IconButton(app, kit.IconButtonProps{Key: "table-filter-remove:" + strconv.Itoa(idx), Icon: "close", IconSize: 14, Label: func() string { return tr("dataView.removeFilter") }, OnClick: func() {
			next := slices.Clone(v.settings.filters.Peek())
			if idx < len(next) {
				v.settings.filters.Set(slices.Delete(next, idx, idx+1))
			}
		}})
	})
}
