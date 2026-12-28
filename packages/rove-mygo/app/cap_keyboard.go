package main

import (
	"strings"

	"github.com/egoist/mygo/ui"
)

var keyboardInput = capability{name: "keyboard"}

var domKeys = func() map[ui.Key][3]string {
	m := map[ui.Key][3]string{
		ui.KeyEnter: {"Enter", "", "Enter"}, ui.KeyEscape: {"Escape", "", "Escape"}, ui.KeyBackspace: {"Backspace", "", "Backspace"}, ui.KeyTab: {"Tab", "", "Tab"}, ui.KeySpace: {" ", "", "Space"},
		ui.KeyDelete: {"Delete", "", "Delete"}, ui.KeyHome: {"Home", "", "Home"}, ui.KeyEnd: {"End", "", "End"}, ui.KeyPageUp: {"PageUp", "", "PageUp"}, ui.KeyPageDown: {"PageDown", "", "PageDown"},
		ui.KeyLeft: {"ArrowLeft", "", "ArrowLeft"}, ui.KeyRight: {"ArrowRight", "", "ArrowRight"}, ui.KeyUp: {"ArrowUp", "", "ArrowUp"}, ui.KeyDown: {"ArrowDown", "", "ArrowDown"},
		ui.KeyMinus: {"-", "_", "Minus"}, ui.KeyEqual: {"=", "+", "Equal"}, ui.KeyComma: {",", "<", "Comma"}, ui.KeyPeriod: {".", ">", "Period"}, ui.KeySlash: {"/", "?", "Slash"}, ui.KeySemicolon: {";", ":", "Semicolon"}, ui.KeyQuote: {"'", "\"", "Quote"},
		ui.KeyBracketLeft: {"[", "{", "BracketLeft"}, ui.KeyBracketRight: {"]", "}", "BracketRight"}, ui.KeyBackslash: {"\\", "|", "Backslash"}, ui.KeyBackquote: {"`", "~", "Backquote"},
	}
	for i, k := range []ui.Key{ui.KeyA, ui.KeyB, ui.KeyC, ui.KeyD, ui.KeyE, ui.KeyF, ui.KeyG, ui.KeyH, ui.KeyI, ui.KeyJ, ui.KeyK, ui.KeyL, ui.KeyM, ui.KeyN, ui.KeyO, ui.KeyP, ui.KeyQ, ui.KeyR, ui.KeyS, ui.KeyT, ui.KeyU, ui.KeyV, ui.KeyW, ui.KeyX, ui.KeyY, ui.KeyZ} {
		c := string(rune('A' + i))
		m[k] = [3]string{strings.ToLower(c), c, "Key" + c}
	}
	for i, k := range []ui.Key{ui.Key0, ui.Key1, ui.Key2, ui.Key3, ui.Key4, ui.Key5, ui.Key6, ui.Key7, ui.Key8, ui.Key9} {
		c := string(rune('0' + i))
		m[k] = [3]string{c, ")!@#$%^&*("[i : i+1], "Digit" + c}
	}
	for i, k := range []ui.Key{ui.KeyF1, ui.KeyF2, ui.KeyF3, ui.KeyF4, ui.KeyF5, ui.KeyF6, ui.KeyF7, ui.KeyF8, ui.KeyF9, ui.KeyF10, ui.KeyF11, ui.KeyF12} {
		n := []string{"F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12"}[i]
		m[k] = [3]string{n, "", n}
	}
	return m
}()

func sendKey(k, physical ui.Key, m ui.Modifiers, repeat, wait bool) {
	d, ok := domKeys[k]
	if !ok {
		return
	}
	name, code := d[0], d[2]
	if m&ui.Shift != 0 && d[1] != "" {
		name = d[1]
	}
	if p, ok := domKeys[physical]; ok {
		code = p[2]
	}
	tell := send
	if wait {
		tell = sendWait
	}
	tell(map[string]any{"t": "key", "k": name, "c": code, "m": mods(m), "r": repeat})
}

func observedKey(ev ui.InputEvent) {
	if n := nodes[typing]; n != nil {
		if n.area == nil {
			return
		}
		fn := strings.HasPrefix(domKeys[ev.Key][0], "F") && len(domKeys[ev.Key][0]) > 1
		if ev.Mods&^ui.Shift == 0 && !fn || areaKeys[ev.Key] != "" {
			return
		}
		n.tellChange()
	}
	sendKey(ev.Key, ev.Physical, ev.Mods, ev.Repeat, true)
}

var areaKeys = map[ui.Key]string{ui.KeyEnter: "Enter", ui.KeyEscape: "Escape", ui.KeyTab: "Tab", ui.KeyUp: "ArrowUp", ui.KeyDown: "ArrowDown", ui.KeyBackspace: "Backspace"}
