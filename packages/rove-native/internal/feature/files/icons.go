package files

import (
	"strconv"
	"strings"
	"sync"

	"github.com/egoist/mygo/ui"
)

type tablerIcon struct {
	stroke float32
	paths  []string
}

var tablerIcons = map[string]tablerIcon{
	"stop-circle":      {2, []string{"M12 21a9 9 0 0 0 9 -9a9 9 0 0 0 -9 -9a9 9 0 0 0 -9 9a9 9 0 0 0 9 9", "M8 9a1 1 0 0 1 1 -1h6a1 1 0 0 1 1 1v6a1 1 0 0 1 -1 1h-6a1 1 0 0 1 -1 -1l0 -6"}},
	"chevron-down":     {3, []string{"M6 9l6 6l6 -6"}},
	"search":           {2, []string{"M3 10a7 7 0 1 0 14 0a7 7 0 1 0 -14 0", "M21 21l-6 -6"}},
	"close":            {2, []string{"M18 6l-12 12", "M6 6l12 12"}},
	"arrow-left":       {2, []string{"M5 12l14 0", "M5 12l6 6", "M5 12l6 -6"}},
	"unfold":           {2, []string{"M9 18l3 3l3 -3", "M12 15v6", "M15 6l-3 -3l-3 3", "M12 3v6"}},
	"fold":             {2, []string{"M12 3v6l3 -3m-6 0l3 3", "M12 21v-6l3 3m-6 0l3 -3", "M4 12l1 0", "M9 12l1 0", "M14 12l1 0", "M19 12l1 0"}},
	"file-next":        {2, []string{"M14 3v4a1 1 0 0 0 1 1h4", "M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2", "M9 15h6", "M12.5 17.5l2.5 -2.5l-2.5 -2.5"}},
	"message-next":     {2, []string{"M8 9h8", "M8 13h5", "M12.5 20.5l-.5 .5l-3 -3h-3a3 3 0 0 1 -3 -3v-8a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v5.5", "M16 19h6", "M19 16l3 3l-3 3"}},
	"file-search":      {2, []string{"M14 3v4a1 1 0 0 0 1 1h4", "M12 21h-5a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v4.5", "M14 17.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0", "M18.5 19.5l2.5 2.5"}},
	"list-tree":        {2, []string{"M9 6h11", "M12 12h8", "M15 18h5", "M5 6v.01", "M8 12v.01", "M11 18v.01"}},
	"chevron-up":       {2, []string{"M6 15l6 -6l6 6"}},
	"check":            {2, []string{"M5 12l5 5l10 -10"}},
	"pencil":           {2, []string{"M4 20h4l10.5 -10.5a1.58 1.58 0 0 0 -4 -4l-10.5 10.5v4", "M13.5 6.5l4 4"}},
	"trash":            {2, []string{"M4 7l16 0", "M10 11l0 6", "M14 11l0 6", "M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12", "M9 7v-4a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4"}},
	"x":                {2, []string{"M6 6l12 12", "M18 6l-12 12"}},
	"minus":            {2, []string{"M5 12l14 0"}},
	"refresh":          {2, []string{"M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4", "M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4"}},
	"file-diff":        {2, []string{"M14 3v4a1 1 0 0 0 1 1h4", "M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2", "M12 10v4", "M9 13h6"}},
	"git-commit":       {2, []string{"M10 20l0 -14a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v14", "M14 20l4 0", "M14 14l4 0"}},
	"git-pull-request": {2, []string{"M4 18a2 2 0 1 0 4 0a2 2 0 1 0 -4 0", "M6 18v-12", "M18 6a2 2 0 1 0 4 0a2 2 0 1 0 -4 0", "M18 6h-4a2 2 0 0 0 -2 2v6", "M14 18a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"}},
	"external":         {2, []string{"M12 6h-6a2 2 0 0 0 -2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-6", "M11 13l9 -9", "M15 4h5v5"}},
}

var (
	iconsOnce   sync.Once
	parsedIcons map[string]*ui.SVG
)

func loadIcons() {
	iconsOnce.Do(func() {
		parsedIcons = make(map[string]*ui.SVG, len(tablerIcons))
		for name, def := range tablerIcons {
			var b strings.Builder
			b.WriteString(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="`)
			b.WriteString(strconv.FormatFloat(float64(def.stroke), 'f', -1, 32))
			b.WriteString(`">`)
			for _, d := range def.paths {
				b.WriteString(`<path d="`)
				b.WriteString(d)
				b.WriteString(`"/>`)
			}
			b.WriteString(`</svg>`)
			parsedIcons[name] = ui.MustParseSVG([]byte(b.String()))
		}
	})
}

func fileSVG(name string) *ui.SVG {
	loadIcons()
	return parsedIcons[name]
}

func fileIcon(name string) ui.Element {
	svg := fileSVG(name)
	if svg == nil {
		return ui.Box()
	}
	return ui.Icon(svg)
}
