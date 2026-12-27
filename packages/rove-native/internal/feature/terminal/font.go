package terminal

import (
	myterm "github.com/egoist/mygo/plugins/terminal"

	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func terminalFont(prefs state.Prefs) myterm.Font {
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
		Family:     theme.Mono(),
		Size:       size,
		Weight:     weight,
		LineHeight: lineHeight,
	}
	if prefs.TermLetterSpacing != 0 {
		font.CellWidth = 1 + float32(prefs.TermLetterSpacing)/(size*0.6)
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
	return rows * 64
}

func (p *pane) setFont(prefs state.Prefs) {
	a := p.currentActive()
	if a == nil || a.term == nil {
		return
	}
	a.term.SetFont(terminalFont(prefs))
}

type cursorLook struct {
	style myterm.CursorStyle
	blink bool
}

func cursorOf(prefs state.Prefs) cursorLook {
	return cursorLook{terminalCursor(prefs), prefs.TermCursorBlink}
}

// The terminal takes its cursor only when it is made, so a change makes it again.
func (p *pane) setCursor(prefs state.Prefs) {
	a := p.currentActive()
	if a == nil || a.cursor == cursorOf(prefs) || p.s == nil || p.Held.Peek().Text != "" {
		return
	}
	p.teardownTerm()
	p.apply(p.snapshot())
}
