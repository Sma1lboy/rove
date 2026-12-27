package editorui

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
)

// Tools is the document bar's pill of editing tools.
func (v *RichView) Tools(roomy bool) {
	Pill(func() {
		label := func(key string) func() string { return func() string { return tr(key) } }
		DocTool(v.App, Tool{Key: "rich-style", Icon: "text-serif", Label: label("rich.turnInto"), Menu: v.typeMenu,
			Off: func() bool { return v.blockOf() == "table" }})
		if roomy {
			DocTool(v.App, Tool{Key: "rich-picture", Icon: "photo", Label: label("rich.picture"), Click: v.editPicture})
			table := Tool{Key: "rich-table", Icon: "table-header", Label: label("rich.blocks.table")}
			if ui.Untrack(v.InTable) {
				table.Label, table.Menu = label("rich.table"), v.tableMenu
			} else {
				table.Click = func() { v.SetBlock("table") }
			}
			DocTool(v.App, table)
		}
		DocTool(v.App, Tool{Key: "rich-insert", Icon: "square-plus", Label: label("rich.insert"), Menu: v.insertMenu})
	})
}

func (v *RichView) typeMenu(m *ui.Menu) {
	now := v.blockOf()
	for _, block := range Blocks[:len(Blocks)-2] {
		m.Item(tr("rich.blocks." + block)).Checked(block == now).Disabled(!v.canHold(block)).OnClick(func() {
			if block != v.blockOf() {
				v.SetBlock(block)
			}
		})
	}
}

func (v *RichView) tableMenu(m *ui.Menu) {
	for i, group := range [][]string{
		{"rowAbove", "rowBelow", "columnLeft", "columnRight"},
		{"alignLeft", "alignCenter", "alignRight"},
		{"deleteRow", "deleteColumn", "deleteTable"},
	} {
		if i > 0 {
			m.Separator()
		}
		for _, op := range group {
			item := m.Item(tr("rich." + op)).OnClick(func() { v.TableOp(op) })
			if op == "deleteTable" {
				item.Danger()
			}
		}
	}
}

func (v *RichView) insertMenu(m *ui.Menu) {
	m.Item(tr("rich.link")).OnClick(v.editLink)
	m.Item(tr("rich.picture")).OnClick(v.editPicture)
	for _, block := range []string{"table", "code", "quote", "rule"} {
		m.Item(tr("rich.blocks." + block)).Disabled(!v.canHold(block)).OnClick(func() { v.SetBlock(block) })
	}
}

// PageMenu adds the editor's own entries to the document's mode menu.
func (v *RichView) PageMenu(m *ui.Menu) {
	m.Item(tr("rich.undo")).Disabled(!v.RT.CanUndo()).OnClick(v.RT.Undo)
	if v.RT.CanRedo() {
		m.Item(tr("rich.redo")).OnClick(v.RT.Redo)
	}
	headings := v.headings()
	if len(headings) == 0 {
		m.Item(tr("rich.noHeadings")).Disabled(true)
	} else {
		m.Submenu(tr("rich.outline"), func(m *ui.Menu) {
			for _, h := range headings {
				m.Item(strings.Repeat("    ", h.level-1) + h.text).OnClick(func() {
					start, _ := v.paraRange(h.index)
					v.RT.SetSelection(start, start)
					v.RT.ScrollToParagraph(h.index, s.Start)
				})
			}
		})
	}
	m.Item(tr("rich.find")).OnClick(func() {
		v.find.open.Set(true)
		v.find.spans.Set(v.find.spans.Peek() + 1)
	})
}

// addressForm asks for a link's or a picture's address.
type addressForm struct {
	open  *ui.Signal[bool]
	value *ui.Signal[string]
	bad   *ui.Signal[bool]
}

func (f addressForm) show(value string) {
	f.value.Set(value)
	f.bad.Set(false)
	f.open.Set(true)
}

func (v *RichView) editLink()    { v.link.show(v.RT.Formatting().Link) }
func (v *RichView) editPicture() { v.picture.show("") }

func (v *RichView) dialogs() {
	v.addressDialog(v.link, "rich.linkTitle", "rich.linkSave", "rich.linkBad", v.SetLink)
	v.addressDialog(v.picture, "rich.pictureTitle", "rich.pictureAdd", "rich.pictureBad", func(typed string) bool {
		src := strings.TrimSpace(typed)
		if src == "" || LinkFrom(src) == "" && !strings.Contains(src, "/") {
			return false
		}
		v.Picture(src)
		return true
	})
}

func (v *RichView) addressDialog(f addressForm, title, add, bad string, submit func(string) bool) {
	sz := typeScale(v.App)
	ui.Dialog(f.open, func(panel ui.Element) {
		panel.Style(s.Width(380), s.Padding(16), s.Gap(10))
		panel.Label(func() string { return tr(title) })
		done := func() {
			if submit(f.value.Peek()) {
				f.open.Set(false)
			} else {
				f.bad.Set(true)
			}
		}
		ui.Text(func() string { return tr(title) }).Style(s.FontSize(sz.Body()), s.FontWeight(s.Semibold))
		input := ui.TextInput(f.value).Label(func() string { return tr(title) }).Key(add + "-input").AutoFocus()
		input.Style(inputStyle(v.App, sz)...)
		input.OnKey(func(e ui.KeyEvent) bool {
			if e.Key == ui.KeyEnter && e.Mods == 0 {
				done()
				return true
			}
			return false
		})
		ui.Show(func() bool { return f.bad.Get() }, func() {
			ui.Text(func() string { return tr(bad) }).Style(s.FontSize(sz.Meta), s.TextColor(func() s.Color { return errorInk(v.App) }))
		})
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Justify(s.End)).Children(func() {
			kit.Button(v.App, kit.ButtonProps{Key: add + "-cancel", Label: func() string { return tr("editor.cancel") }, OnClick: func() { f.open.Set(false) }})
			kit.Button(v.App, kit.ButtonProps{Key: add, Label: func() string { return tr(add) }, Tone: kit.Primary, OnClick: done})
		})
	})
}
