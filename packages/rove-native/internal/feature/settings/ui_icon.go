package settings

import (
	"strings"
	"sync"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/icons"
)

var extraIconPaths = map[string][]string{
	"bell":        {"M10 5a2 2 0 1 1 4 0a7 7 0 0 1 4 6v3a1 1 0 0 0 1 1h-14a1 1 0 0 0 1 -1v-3a7 7 0 0 1 4 -6", "M9 17v1a3 3 0 0 0 6 0v-1"},
	"keyboard":    {"M3 7a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2z", "M7 9h.01", "M11 9h.01", "M15 9h.01", "M19 9h.01", "M7 13h.01", "M11 13h.01", "M15 13h.01", "M19 13h.01", "M8 16h8"},
	"microphone":  {"M12 3a3 3 0 0 0 -3 3v6a3 3 0 0 0 6 0v-6a3 3 0 0 0 -3 -3z", "M5 11a7 7 0 0 0 14 0", "M12 18v3", "M8 21h8"},
	"info-circle": {"M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0", "M12 9h.01", "M11 12a1 1 0 0 1 1 -1h1v4a1 1 0 0 1 1 1", "M10 16h4"},
	"code":        {"M7 8l-4 4l4 4", "M17 8l4 4l-4 4", "M14 4l-4 16"},
	"monitor":     {"M3 5a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2z", "M7 21h10", "M12 17v4"},
	"arrow-up":    {"M12 5l0 14", "M18 11l-6 -6l-6 6"},
	"arrow-down":  {"M12 5l0 14", "M18 13l-6 6l-6 -6"},
}

var (
	extraIconsOnce sync.Once
	extraIcons     map[string]*ui.SVG
)

func navIcon(name string) ui.Element {
	extraIconsOnce.Do(func() {
		extraIcons = make(map[string]*ui.SVG, len(extraIconPaths))
		for n, ds := range extraIconPaths {
			var b strings.Builder
			b.WriteString(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">`)
			for _, d := range ds {
				b.WriteString(`<path d="`)
				b.WriteString(d)
				b.WriteString(`"/>`)
			}
			b.WriteString(`</svg>`)
			extraIcons[n] = ui.MustParseSVG([]byte(b.String()))
		}
	})
	if svg, ok := extraIcons[name]; ok {
		return ui.Icon(svg)
	}
	return icons.Icon(name)
}
