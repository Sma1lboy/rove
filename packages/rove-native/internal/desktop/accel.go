package desktop

import (
	"regexp"
	"strings"
)

var (
	acceleratorMods  = map[string]string{"cmd": "Command", "ctrl": "Control", "alt": "Alt", "shift": "Shift"}
	acceleratorNames = map[string]string{
		"return": "Return", "enter": "Return", "space": "Space", "escape": "Esc", "esc": "Esc", "tab": "Tab",
		"up": "Up", "down": "Down", "left": "Left", "right": "Right", "pageup": "PageUp", "pagedown": "PageDown",
	}
	functionKey  = regexp.MustCompile(`^f\d{1,2}$`)
	printableKey = regexp.MustCompile("^[a-z0-9,./\\\\\\[\\]=;'`-]$")
)

func accelerator(chord string) string {
	parts := strings.Split(strings.ToLower(strings.TrimSpace(chord)), "+")
	key := parts[len(parts)-1]
	var out []string
	held := false
	for _, part := range parts[:len(parts)-1] {
		name, ok := acceleratorMods[part]
		if !ok {
			return ""
		}
		held = held || part != "shift"
		out = append(out, name)
	}
	name, ok := acceleratorNames[key]
	function := functionKey.MatchString(key)
	if !ok && (function || printableKey.MatchString(key)) {
		name, ok = strings.ToUpper(key), true
	}
	if !ok || !(held || function) {
		return ""
	}
	return strings.Join(append(out, name), "+")
}
