package keys

import (
	"strings"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/state"
)

func ParseUIChord(chord string) (ui.Modifiers, ui.Key, bool) {
	parts := strings.Split(chord, "+")
	if len(parts) == 0 {
		return 0, 0, false
	}
	keyName := parts[len(parts)-1]
	var mods ui.Modifiers
	for _, part := range parts[:len(parts)-1] {
		switch part {
		case "ctrl":
			mods |= ui.Ctrl
		case "cmd":
			mods |= ui.Super
		case "alt":
			mods |= ui.Alt
		case "shift":
			mods |= ui.Shift
		default:
			return 0, 0, false
		}
	}
	named := map[string]ui.Key{
		"enter": ui.KeyEnter, "escape": ui.KeyEscape, "backspace": ui.KeyBackspace, "tab": ui.KeyTab,
		"space": ui.KeySpace, "delete": ui.KeyDelete, "insert": ui.KeyInsert, "home": ui.KeyHome,
		"end": ui.KeyEnd, "pageup": ui.KeyPageUp, "pagedown": ui.KeyPageDown,
		"left": ui.KeyLeft, "right": ui.KeyRight, "up": ui.KeyUp, "down": ui.KeyDown,
		"f1": ui.KeyF1, "f2": ui.KeyF2, "f3": ui.KeyF3, "f4": ui.KeyF4, "f5": ui.KeyF5, "f6": ui.KeyF6,
		"f7": ui.KeyF7, "f8": ui.KeyF8, "f9": ui.KeyF9, "f10": ui.KeyF10, "f11": ui.KeyF11, "f12": ui.KeyF12,
		"-": ui.KeyMinus, "=": ui.KeyEqual, ",": ui.KeyComma, ".": ui.KeyPeriod, "/": ui.KeySlash,
		";": ui.KeySemicolon, "'": ui.KeyQuote, "[": ui.KeyBracketLeft, "]": ui.KeyBracketRight,
		"\\": ui.KeyBackslash, "`": ui.KeyBackquote,
	}
	if key, ok := named[keyName]; ok {
		return mods, key, true
	}
	if len([]rune(keyName)) == 1 {
		r := []rune(keyName)[0]
		switch {
		case r >= 'a' && r <= 'z':
			return mods, ui.KeyA + ui.Key(r-'a'), true
		case r >= '0' && r <= '9':
			return mods, ui.Key0 + ui.Key(r-'0'), true
		}
	}
	return 0, 0, false
}

func RegisterGlobalShortcuts(app *state.App, reg *feature.Registry, store *Store, surface Surface, _ string) {
	snap := store.Snapshot()
	if snap == nil {
		return
	}
	for _, row := range snap.Rows {
		if len(row.Keys) == 0 || !appliesOn(row, false, surface) {
			continue
		}
		row := row
		for _, chord := range row.Keys {
			mods, key, ok := ParseUIChord(chord)
			if !ok {
				continue
			}
			if key == ui.KeyEnter || key == ui.KeyEscape || key == ui.KeyTab || key == ui.KeySpace {
				if mods == 0 {
					continue
				}
			}
			chord := chord
			ui.Shortcut(mods, key, func() {
				if store.Composing() || app.PaletteOpen.Peek() || app.HelpOpen.Peek() {
					return
				}
				store.CancelHold()
				store.Disarm()
				Run(app, reg, row.ID, chord)
			})
		}
	}
}
