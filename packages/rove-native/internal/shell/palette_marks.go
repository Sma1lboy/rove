package shell

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/state"
)

func shortcutLabel(sc ui.KeyShortcut) string {
	if sc.IsZero() {
		return ""
	}
	if text := ui.ShortcutText(sc.Mods, sc.Key); text != "" {
		return text
	}
	glyph := keyGlyph(sc.Key)
	if glyph == "" {
		return ""
	}
	prefix := strings.TrimSuffix(ui.ShortcutText(sc.Mods, ui.KeyK), "K")
	return prefix + glyph
}

func keyGlyph(key ui.Key) string {
	switch key {
	case ui.KeyBracketLeft:
		return "["
	case ui.KeyBracketRight:
		return "]"
	case ui.KeyBackslash:
		return "\\"
	case ui.KeyBackquote:
		return "`"
	case ui.KeySemicolon:
		return ";"
	case ui.KeyQuote:
		return "'"
	}
	return ""
}

func paletteStatusDots(app *state.App, status *bridge.RowStatus) {
	look := "idle"
	if status != nil {
		switch status.Kind {
		case "busy", "running":
			look = "working"
		case "needs-input":
			look = "waiting"
		case "attention":
			if status.Reason == "rate_limited" && status.AutoResumes {
				look = "paused"
			} else {
				look = "error"
			}
		case "unseen":
			look = "done"
		}
	}
	ui.Box().Style(s.Width(11), s.Height(11), s.NoShrink(true)).Draw(func(p *ui.Painter, r ui.Rect) {
		pal := app.Palette.Peek()
		color := pal.Muted
		switch look {
		case "working":
			color = pal.Info
		case "waiting":
			color = pal.Warning
		case "paused":
			color = pal.Muted
		case "error":
			color = pal.Error
		case "done":
			color = pal.Success
		}
		shapes := map[string][]int{
			"paused": {0, 3, 6, 2, 5, 8},
			"error":  {0, 4, 8, 2, 6},
			"done":   {3, 7, 5, 2},
			"idle":   {1, 2, 5, 8, 7, 6, 3, 0},
		}
		bright := float32(1)
		if look == "idle" {
			bright = 0.6
		}
		level := func(dot int) float32 {
			if look == "working" || look == "waiting" {
				return 1
			}
			for _, d := range shapes[look] {
				if d == dot {
					return bright
				}
			}
			return 0.12
		}
		for dot := 0; dot < 9; dot++ {
			lv := level(dot)
			if look == "done" && lv < 0.4 {
				lv = 0.4
			}
			col, row := float32(dot%3), float32(dot/3)
			p.Fill(ui.Rect{X: r.X + col*4, Y: r.Y + row*4, W: 3, H: 3}, color.Alpha(lv), 1.5)
		}
	})
}
