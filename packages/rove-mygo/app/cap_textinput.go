package main

import (
	"unicode/utf8"

	"github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
)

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
			if t := o[2].(string); n.upToDate(o[3]) && t != n.text.Peek() {
				n.told = t
				n.text.Set(t)
			}
		},
		"sel": func(n *node, o []any) {
			if n.area != nil && n.upToDate(o[4]) {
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

func (n *node) upToDate(seen any) bool { return n.edited == num(seen) }

func createField(n *node) { n.text, n.ph = ui.NewSignal(""), ui.NewSignal("") }

func mountArea(n *node, _ string, st style.Attr) {
	e := ui.TextAreaBase(n.text).Placeholder(n.ph.Get).Lines(1, 1000).OnTextKey(n.textKey).OnCompose(n.composing)
	n.el = e.Element
	n.edits(areaField{e}, st)
}

func mountField(n *node, _ string, st style.Attr) {
	e := ui.TextInputBase(n.text).Placeholder(n.ph.Get).OnTextKey(n.textKey).OnCompose(n.composing)
	n.el = e.Element
	n.edits(inputField{e}, st)
}

func (n *node) textKey(k ui.TextKey) bool {
	name := areaKeys[k.Key]
	if name == "" || k.Key == ui.KeyEnter && k.Mods == ui.Shift {
		return false
	}
	n.tellChange()
	tell := send
	if k.Key == ui.KeyEnter || k.Key == ui.KeyEscape || k.Key == ui.KeyTab {
		tell = sendWait
	}
	tell(map[string]any{"t": "key", "i": n.id, "k": name, "m": mods(k.Mods)})
	return k.Key == ui.KeyEnter || k.Key == ui.KeyEscape || k.Key == ui.KeyTab
}

func (n *node) tellText(t string, a, z int, composing bool) {
	latSince("input", upMS(), "text")
	n.edited++
	n.told, n.toldComposing = t, composing
	send(map[string]any{"t": "input", "i": n.id, "n": n.edited, "v": t, "a": units(t, a), "z": units(t, z), "c": composing})
}

func (n *node) tellChange() {
	if t := n.text.Peek(); t != n.told && !n.toldComposing {
		a, z := n.area.TextSelection()
		n.tellText(t, a, z, false)
	}
}

func (n *node) composing(part string) {
	if part != "" {
		t := []rune(n.text.Peek())
		at, _ := n.area.TextSelection()
		after := at + utf8.RuneCountInString(part)
		n.tellText(string(t[:at])+part+string(t[at:]), after, after, true)
		return
	}
	ctx.Post(func() {
		if n.toldComposing {
			a, z := n.area.TextSelection()
			n.tellText(n.text.Peek(), a, z, false)
		}
	})
}

func (n *node) edits(in textField, st style.Attr) {
	n.area = in
	n.el.Style(style.MinHeight(0), st).OnFocus(func(on bool) { focusedOn(n.id, on) })
	ui.Effect(func() {
		n.text.Get()
		n.tellChange()
	})
}
