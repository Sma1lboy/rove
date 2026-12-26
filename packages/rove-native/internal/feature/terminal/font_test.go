package terminal

import (
	"testing"

	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func TestTerminalFontUsesPrefs(t *testing.T) {
	def := terminalFont(state.Prefs{})
	if def.Family != theme.MonoFont || def.Size != 15 || def.Weight != 400 || def.LineHeight != 1.15 {
		t.Fatalf("default font = %+v", def)
	}
	custom := terminalFont(state.Prefs{
		MonoFont:          "Fira Code",
		TermFontSize:      18,
		TermFontWeight:    600,
		TermLineHeight:    130,
		TermLetterSpacing: 1,
	})
	if custom.Family != "Fira Code, "+theme.MonoFont || custom.Size != 18 || custom.Weight != 600 || custom.LineHeight != 1.3 {
		t.Fatalf("custom font = %+v", custom)
	}
}
