package terminal

import (
	"fmt"

	myterm "github.com/egoist/mygo/plugins/terminal"
	"github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func SetFocusHandler(app *state.App, fn func(taskID, tabID, leafID string)) {
	m := managerFor(app)
	m.mu.Lock()
	m.focusFn = fn
	m.mu.Unlock()
}

func (m *manager) focusEvent(p *pane) {
	m.mu.Lock()
	fn := m.focusFn
	m.mu.Unlock()
	if fn == nil {
		return
	}
	leaf := p.leaf
	if leaf == "" {
		leaf = "leaf-1"
	}
	fn(p.taskID, p.tabID, leaf)
}

func SetQuoteHandler(app *state.App, fn func(taskID, tabID, text string) bool) {
	m := managerFor(app)
	m.mu.Lock()
	m.quoteFn = fn
	m.mu.Unlock()
}

func (m *manager) quoteEvent(p *pane, text string) bool {
	m.mu.Lock()
	fn := m.quoteFn
	m.mu.Unlock()
	if fn == nil {
		return false
	}
	return fn(p.taskID, p.tabID, text)
}

func SetKeyHandler(app *state.App, fn func(mods ui.Modifiers, key ui.Key) bool) {
	m := managerFor(app)
	m.mu.Lock()
	m.keys = fn
	m.mu.Unlock()
}

func PaneSize(app *state.App, taskID, tabID, leafID string) (cols, rows int, ok bool) {
	m := managerIf(app)
	if m == nil {
		return 0, 0, false
	}
	p := m.activePane(taskID, tabID, leafID)
	if p == nil {
		p = m.pane(taskID, tabID, leafID)
	}
	if p == nil {
		return 0, 0, false
	}
	a := p.currentActive()
	if a != nil && a.term != nil {
		cols, rows = a.term.Size()
		return cols, rows, cols > 0 && rows > 0
	}
	if t := p.Term.Peek(); t != nil {
		cols, rows = t.Size()
		return cols, rows, cols > 0 && rows > 0
	}
	return 0, 0, false
}

func terminalTheme(p theme.Palette) *myterm.Theme {
	return &myterm.Theme{
		Foreground: p.Ink,
		Background: p.Paper,
		Cursor:     p.Accent,
		CursorText: p.Paper,
		Selection:  p.Menu,
		Palette: [16]style.Color{
			p.Paper, p.Error, p.Success, p.Warning,
			p.Info, p.Merged, p.AccentHover, p.Muted,
			p.Subtle, p.Error, p.Success, p.Warning,
			p.Info, p.Merged, p.AccentHover, p.Ink,
		},
	}
}

func colorHex(c style.Color) string {
	return fmt.Sprintf("#%02x%02x%02x", c.R, c.G, c.B)
}
