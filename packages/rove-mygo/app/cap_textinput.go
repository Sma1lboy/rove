package main

import (
	"github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
)

const nothingFromPage = "\x00"

type textField interface {
	TextSelection() (int, int)
	Select(a, z int)
}
type areaField struct{ *ui.TextAreaElement }
type inputField struct{ *ui.TextInputElement }

func (f areaField) Select(a, z int)  { f.SetTextSelection(a, z) }
func (f inputField) Select(a, z int) { f.SetTextSelection(a, z) }

var textInput = capability{
	name: "text input",
	ops: map[string]func(*node, []any){
		"ph": func(n *node, o []any) {
			t, _ := o[2].(string)
			n.ph.Set(t)
		},
		"v": func(n *node, o []any) {
			n.fromJS = o[2].(string)
			n.text.Set(n.fromJS)
		},
		"sel": func(n *node, o []any) {
			if n.area != nil {
				t := n.text.Peek()
				n.area.Select(runes(t, num(o[2])), runes(t, num(o[3])))
			}
		},
	},
	kinds: map[string]kind{
		"area":  {createField, mountArea},
		"field": {createField, mountField},
	},
}

func createField(n *node) { n.text, n.ph = ui.NewSignal(""), ui.NewSignal("") }

func mountArea(n *node, _ string, st style.Attr) {
	e := ui.TextAreaBase(n.text).Placeholder(n.ph.Get).Lines(1, 1000).OnTextKey(n.textKey)
	n.el = e.Element
	n.edits(areaField{e}, st)
}

func mountField(n *node, _ string, st style.Attr) {
	e := ui.TextInputBase(n.text).Placeholder(n.ph.Get).OnTextKey(n.textKey)
	n.el = e.Element
	n.edits(inputField{e}, st)
}

func (n *node) textKey(k ui.TextKey) bool {
	name := areaKeys[k.Key]
	if name == "" || k.Key == ui.KeyEnter && k.Mods == ui.Shift {
		return false
	}
	tell := send
	if k.Key == ui.KeyEnter || k.Key == ui.KeyEscape || k.Key == ui.KeyTab {
		tell = sendWait
	}
	tell(map[string]any{"t": "key", "i": n.id, "k": name, "m": mods(k.Mods)})
	return k.Key == ui.KeyEnter || k.Key == ui.KeyEscape
}

func (n *node) edits(in textField, st style.Attr) {
	n.area = in
	n.el.Style(style.MinHeight(0), st).OnFocus(func(on bool) { focusedOn(n.id, on) })
	first := true
	ui.Effect(func() {
		t := n.text.Get()
		if first || t == n.fromJS {
			first, n.fromJS = false, nothingFromPage
			return
		}
		a, z := in.TextSelection()
		send(map[string]any{"t": "input", "i": n.id, "v": t, "a": units(t, a), "z": units(t, z)})
	})
}
