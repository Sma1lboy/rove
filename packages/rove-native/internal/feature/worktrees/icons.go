package worktrees

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

const svgHead = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">`

var (
	mergeIcon = ui.MustParseSVG([]byte(svgHead + `<path d="M5 18a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M5 6a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M15 12a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M7 8l0 8"/><path d="M7 8a4 4 0 0 0 4 4h4"/></svg>`))
	trashIcon = ui.MustParseSVG([]byte(svgHead + `<path d="M4 7l16 0"/><path d="M10 11l0 6"/><path d="M14 11l0 6"/><path d="M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12"/><path d="M9 7v-3a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3"/></svg>`))
	closeIcon = ui.MustParseSVG([]byte(svgHead + `<path d="M18 6l-12 12"/><path d="M6 6l12 12"/></svg>`))
)

func iconButton(app *state.App, key string, icon *ui.SVG) ui.Element {
	b := ui.ButtonBase().Key(key).Style(
		s.Width(28), s.Height(28), s.NoShrink(true), s.Radius(999), s.Align(s.Center), s.Justify(s.Center),
		s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		s.Hover(
			s.Background(func() s.Color { return app.Palette.Get().Hover }),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		),
	)
	b.Children(func() { ui.Icon(icon).Style(s.Width(14), s.Height(14)) })
	return b
}
