package keys

import (
	"strings"
	"unicode"

	"github.com/egoist/mygo/ui"
)

var modAliases = map[string]string{
	"ctrl": "ctrl", "control": "ctrl", "ctl": "ctrl",
	"cmd": "cmd", "command": "cmd", "meta": "cmd", "super": "cmd", "win": "cmd",
	"alt": "alt", "option": "alt", "opt": "alt",
	"shift": "shift",
}

var keyAliases = map[string]string{
	"esc": "escape", "spacebar": "space", "pgup": "pageup", "pgdn": "pagedown", "pgdown": "pagedown",
	"return": "enter",
}

var namedKeys = map[string]bool{
	"up": true, "down": true, "left": true, "right": true,
	"pageup": true, "pagedown": true, "home": true, "end": true,
	"insert": true, "delete": true, "backspace": true, "tab": true,
	"space": true, "escape": true, "enter": true,
	"f1": true, "f2": true, "f3": true, "f4": true, "f5": true, "f6": true,
	"f7": true, "f8": true, "f9": true, "f10": true, "f11": true, "f12": true,
}

func NormalizeChord(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	upperLetter := len([]rune(trimmed)) == 1 && trimmed[0] >= 'A' && trimmed[0] <= 'Z'
	lower := strings.ToLower(trimmed)
	parts := strings.Split(lower, "+")
	key := parts[len(parts)-1]
	parts = parts[:len(parts)-1]
	if key == "" && len(parts) > 0 && parts[len(parts)-1] == "" {
		key = "+"
		parts = parts[:len(parts)-1]
	}
	if key == "" {
		return ""
	}
	mods := map[string]bool{}
	for _, part := range parts {
		mod := modAliases[strings.TrimSpace(part)]
		if mod == "" {
			return ""
		}
		mods[mod] = true
	}
	if upperLetter && len([]rune(key)) == 1 {
		mods["shift"] = true
	}
	if alias := keyAliases[key]; alias != "" {
		key = alias
	}
	if len([]rune(key)) > 1 && !namedKeys[key] {
		return ""
	}
	var ordered []string
	for _, mod := range []string{"ctrl", "cmd", "alt", "shift"} {
		if mods[mod] {
			ordered = append(ordered, mod)
		}
	}
	if len(ordered) == 0 {
		return key
	}
	return strings.Join(ordered, "+") + "+" + key
}

var modifierGlyphs = map[string]string{
	"ctrl": "⌃", "control": "⌃", "alt": "⌥", "opt": "⌥", "option": "⌥",
	"shift": "⇧", "cmd": "⌘", "command": "⌘", "meta": "⌘", "super": "⌘",
}

var keyGlyphs = map[string]string{
	"enter": "⏎", "return": "⏎", "esc": "⎋", "escape": "⎋", "space": "␣",
	"up": "↑", "down": "↓", "left": "←", "right": "→",
	"backspace": "⌫", "delete": "⌦", "del": "⌦",
	"pgup": "⇞", "pageup": "⇞", "pgdn": "⇟", "pagedown": "⇟",
	"home": "↖", "end": "↘",
}

func formatKey(key string, upper bool) string {
	if strings.Contains(key, "/") {
		parts := strings.Split(key, "/")
		for i, part := range parts {
			parts[i] = formatKey(part, upper)
		}
		return strings.Join(parts, "/")
	}
	low := strings.ToLower(key)
	if low == "tab" {
		return "tab"
	}
	if glyph := keyGlyphs[low]; glyph != "" {
		return glyph
	}
	if len(low) >= 2 && low[0] == 'f' {
		allDigits := true
		for _, r := range low[1:] {
			if !unicode.IsDigit(r) {
				allDigits = false
				break
			}
		}
		if allDigits {
			return strings.ToUpper(low)
		}
	}
	if !upper {
		return key
	}
	if len([]rune(low)) == 1 && low[0] >= 'a' && low[0] <= 'z' {
		return strings.ToUpper(low)
	}
	return key
}

func FormatChord(chord string) string {
	text := strings.TrimSpace(chord)
	if text == "" {
		return ""
	}
	parts := strings.Split(text, "+")
	if len(parts) == 1 {
		return formatKey(parts[0], false)
	}
	key := parts[len(parts)-1]
	mods := make([]string, 0, len(parts)-1)
	for _, part := range parts[:len(parts)-1] {
		if glyph := modifierGlyphs[strings.ToLower(strings.TrimSpace(part))]; glyph != "" {
			mods = append(mods, glyph)
		} else {
			mods = append(mods, part)
		}
	}
	return strings.Join(mods, "") + " " + formatKey(key, true)
}

func FormatPrefixChord(prefixFirst, second string) string {
	first := FormatChord(prefixFirst)
	if first == "" {
		return ""
	}
	if second == "" {
		return first
	}
	if strings.Contains(second, "+") {
		return first + " + " + FormatChord(second)
	}
	return first + " + " + formatKey(second, true)
}

func macDesktopChord(chord string) string {
	if chord == "ctrl+q" {
		return ""
	}
	if strings.HasPrefix(chord, "ctrl+") && chord != "ctrl+c" {
		return "cmd+" + strings.TrimPrefix(chord, "ctrl+")
	}
	return chord
}

var macOnly = map[string][]string{
	"palette.open":               {"cmd+k"},
	"settings.open":              {"cmd+,"},
	"files.quickOpen":            {"cmd+p"},
	"files.searchText":           {"cmd+shift+f"},
	"task.new.global":            {"cmd+n"},
	"help.open":                  {"cmd+/", "f1"},
	"chat.tab.rename":            {"cmd+shift+i", "f2"},
	"workspace.split.rename":     {"cmd+shift+i", "f2"},
	"chat.tab.cycle-next":        {"cmd+]", "ctrl+tab"},
	"chat.tab.cycle-prev":        {"cmd+[", "ctrl+shift+tab"},
	"workspace.split.right":      {"cmd+d", "cmd+\\"},
	"workspace.split.down":       {"cmd+shift+d"},
	"workspace.split.focus-next": {"cmd+alt+down", "f3"},
	"focus.next":                 {"cmd+alt+right", "f4"},
	"focus.previous":             {"cmd+alt+left"},
	"attention.next":             {"cmd+j", "f7"},
	"terminal.reset":             {"cmd+alt+r", "f5"},
	"sidebar.search.enter":       {"/", "cmd+f"},
	"sidebar.delete":             {"d", "cmd+backspace"},
}

func macDesktopKeys(id string, chords []string) []string {
	if mapped, ok := macOnly[id]; ok {
		return append([]string{}, mapped...)
	}
	out := make([]string, 0, len(chords))
	for _, chord := range chords {
		if mapped := macDesktopChord(chord); mapped != "" {
			out = append(out, mapped)
		}
	}
	return out
}

func macDesktopHint(id, hint string) string {
	if hint == "" || strings.Contains(hint, " ") {
		return hint
	}
	if mapped, ok := macOnly[id]; ok {
		return mapped[0]
	}
	return macDesktopChord(hint)
}

func keyName(key ui.Key) string {
	switch key {
	case ui.KeyEnter:
		return "enter"
	case ui.KeyEscape:
		return "escape"
	case ui.KeyBackspace:
		return "backspace"
	case ui.KeyTab:
		return "tab"
	case ui.KeySpace:
		return "space"
	case ui.KeyDelete:
		return "delete"
	case ui.KeyInsert:
		return "insert"
	case ui.KeyHome:
		return "home"
	case ui.KeyEnd:
		return "end"
	case ui.KeyPageUp:
		return "pageup"
	case ui.KeyPageDown:
		return "pagedown"
	case ui.KeyLeft:
		return "left"
	case ui.KeyRight:
		return "right"
	case ui.KeyUp:
		return "up"
	case ui.KeyDown:
		return "down"
	case ui.KeyF1:
		return "f1"
	case ui.KeyF2:
		return "f2"
	case ui.KeyF3:
		return "f3"
	case ui.KeyF4:
		return "f4"
	case ui.KeyF5:
		return "f5"
	case ui.KeyF6:
		return "f6"
	case ui.KeyF7:
		return "f7"
	case ui.KeyF8:
		return "f8"
	case ui.KeyF9:
		return "f9"
	case ui.KeyF10:
		return "f10"
	case ui.KeyF11:
		return "f11"
	case ui.KeyF12:
		return "f12"
	case ui.KeyMinus:
		return "-"
	case ui.KeyEqual:
		return "="
	case ui.KeyComma:
		return ","
	case ui.KeyPeriod:
		return "."
	case ui.KeySlash:
		return "/"
	case ui.KeySemicolon:
		return ";"
	case ui.KeyQuote:
		return "'"
	case ui.KeyBracketLeft:
		return "["
	case ui.KeyBracketRight:
		return "]"
	case ui.KeyBackslash:
		return "\\"
	case ui.KeyBackquote:
		return "`"
	}
	if key >= ui.Key0 && key <= ui.Key9 {
		return string(rune('0' + int(key-ui.Key0)))
	}
	if key >= ui.KeyA && key <= ui.KeyZ {
		return string(rune('a' + int(key-ui.KeyA)))
	}
	return ""
}

func ChordCandidates(mods ui.Modifiers, key ui.Key) []string {
	name := keyName(key)
	if name == "" {
		return nil
	}
	var modParts []string
	if mods&ui.Ctrl != 0 {
		modParts = append(modParts, "ctrl")
	}
	if mods&ui.Super != 0 {
		modParts = append(modParts, "cmd")
	}
	if mods&ui.Alt != 0 {
		modParts = append(modParts, "alt")
	}
	single := len([]rune(name)) == 1
	shift := mods&ui.Shift != 0
	if shift && !single {
		modParts = append(modParts, "shift")
	}
	if len(modParts) == 0 {
		if shift {
			return []string{"shift+" + name, name}
		}
		return []string{name}
	}
	held := strings.Join(modParts, "+") + "+"
	if shift && single {
		if mods&ui.Super != 0 && key >= ui.KeyA && key <= ui.KeyZ {
			return []string{held + "shift+" + name}
		}
		return nil
	}
	return []string{held + name}
}
