package terminal

import (
	"strings"

	myterm "github.com/egoist/mygo/plugins/terminal"

	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func terminalFont(prefs state.Prefs) myterm.Font {
	family := theme.MonoFont
	if custom := strings.TrimSpace(prefs.MonoFont); custom != "" {
		family = custom + ", " + theme.MonoFont
	}
	size := float32(prefs.TermFontSize)
	if size <= 0 {
		size = 15
	}
	weight := prefs.TermFontWeight
	if weight == 0 {
		weight = 400
	}
	lineHeight := float32(prefs.TermLineHeight / 100)
	if lineHeight <= 0 {
		lineHeight = 1.15
	}
	return myterm.Font{
		Family:     family,
		Size:       size,
		Weight:     weight,
		LineHeight: lineHeight,
	}
}

func (p *pane) setFont(prefs state.Prefs) {
	a := p.currentActive()
	if a == nil || a.term == nil {
		return
	}
	a.term.SetFont(terminalFont(prefs))
}
