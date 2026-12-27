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
	font := myterm.Font{
		Family:     family,
		Size:       size,
		Weight:     weight,
		LineHeight: lineHeight,
	}
	if !prefs.FontLigatures {
		font.Features = []string{"-calt", "-liga", "-clig"}
	}
	return font
}

func terminalCursor(prefs state.Prefs) myterm.CursorStyle {
	switch prefs.TermCursorStyle {
	case "bar":
		return myterm.CursorBar
	case "underline":
		return myterm.CursorUnderline
	default:
		return myterm.CursorBlock
	}
}

func terminalScrollback(prefs state.Prefs) int {
	rows := prefs.ScrollbackRows
	if rows <= 0 {
		rows = 1000
	}
	return rows * 2048
}

func (p *pane) setFont(prefs state.Prefs) {
	a := p.currentActive()
	if a == nil || a.term == nil {
		return
	}
	a.term.SetFont(terminalFont(prefs))
}
