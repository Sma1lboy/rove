package newsession

import (
	"fmt"
	"strings"
	"sync"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/icons"
)

var localIconPaths = map[string][]string{
	"git-branch":      {"M5 18a2 2 0 1 0 4 0a2 2 0 1 0 -4 0", "M5 6a2 2 0 1 0 4 0a2 2 0 1 0 -4 0", "M15 6a2 2 0 1 0 4 0a2 2 0 1 0 -4 0", "M7 8l0 8", "M9 18h6a2 2 0 0 0 2 -2v-5", "M14 14l3 -3l3 3"},
	"device-desktop":  {"M3 5a1 1 0 0 1 1 -1h16a1 1 0 0 1 1 1v10a1 1 0 0 1 -1 1h-16a1 1 0 0 1 -1 -1v-10", "M7 20h10", "M9 16v4", "M15 16v4"},
	"device-laptop":   {"M3 19l18 0", "M5 6m0 1a1 1 0 0 1 1 -1h12a1 1 0 0 1 1 1v8a1 1 0 0 1 -1 1h-12a1 1 0 0 1 -1 -1l0 -8"},
	"cloud-computing": {"M6.657 18c-2.572 0 -4.657 -2.007 -4.657 -4.483c0 -2.475 2.085 -4.482 4.657 -4.482c.393 -1.762 1.794 -3.2 3.675 -3.773c1.88 -.572 3.952 -.126 5.091 1.229c1.139 1.354 1.131 3.305 .017 4.648", "M12 16l0 6", "M9 19l3 3l3 -3"},
	"arrow-up":        {"M12 5l0 14", "M18 11l-6 -6l-6 6"},
	"clock":           {"M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0", "M12 7v5l3 2"},
	"star":            {"M12 17.75l-6.172 3.245l1.179 -6.873l-5 -4.867l6.9 -1l3.086 -6.253l3.086 6.253l6.9 1l-5 4.867l1.179 6.873z"},
	"folder-plus":     {"M12 19h-7a2 2 0 0 1 -2 -2v-11a2 2 0 0 1 2 -2h4l3 3h7a2 2 0 0 1 2 2v2.5", "M16 19h6", "M19 16v6"},
	"chevrondown":     {"M6 9l6 6l6 -6"},
}

var localIcons struct {
	mu    sync.Mutex
	cache map[string]*ui.SVG
}

func localIcon(name string) *ui.SVG {
	localIcons.mu.Lock()
	defer localIcons.mu.Unlock()
	if localIcons.cache == nil {
		localIcons.cache = map[string]*ui.SVG{}
	}
	if svg, ok := localIcons.cache[name]; ok {
		return svg
	}
	ds, ok := localIconPaths[name]
	if !ok {
		return nil
	}
	var b strings.Builder
	b.WriteString(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">`)
	for _, d := range ds {
		fmt.Fprintf(&b, `<path d="%s"/>`, d)
	}
	b.WriteString(`</svg>`)
	svg, err := ui.ParseSVG([]byte(b.String()))
	if err != nil {
		return nil
	}
	localIcons.cache[name] = svg
	return svg
}

func icon(name string) ui.Element {
	if svg, ok := icons.Lookup(name); ok {
		return ui.Icon(svg)
	}
	if svg := localIcon(name); svg != nil {
		return ui.Icon(svg)
	}
	return ui.Box()
}

func parseEngineIcon(icon *rawEngineIcon) (*ui.SVG, ui.ImageSource) {
	if icon == nil {
		return nil, nil
	}
	if icon.Image != "" {
		if img, err := icons.DecodeDataURL(icon.Image); err == nil {
			return nil, img
		}
	}
	if len(icon.Paths) == 0 {
		return nil, nil
	}
	viewBox := icon.ViewBox
	if viewBox == "" {
		viewBox = "0 0 24 24"
	}
	var b strings.Builder
	var defs strings.Builder
	fmt.Fprintf(&b, `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="%s">`, viewBox)
	for i, p := range icon.Paths {
		if p.D == "" {
			continue
		}
		fill := p.Fill
		if fill == "" {
			fill = "currentColor"
		}
		rule := ""
		if p.EvenOdd {
			rule = ` fill-rule="evenodd"`
		}
		if len(p.Fade) == 4 {
			id := fmt.Sprintf("fade%d", i)
			fmt.Fprintf(&defs, `<linearGradient id="%s" gradientUnits="userSpaceOnUse" x1="%g" y1="%g" x2="%g" y2="%g">`, id, p.Fade[0], p.Fade[1], p.Fade[2], p.Fade[3])
			fmt.Fprintf(&defs, `<stop offset="0" stop-color="%s"/><stop offset="1" stop-color="%s" stop-opacity="0"/>`, fill, fill)
			fmt.Fprintf(&b, `<path d="%s" fill="url(#%s)"%s/>`, p.D, id, rule)
			continue
		}
		fmt.Fprintf(&b, `<path d="%s" fill="%s"%s/>`, p.D, fill, rule)
	}
	b.WriteString(`</svg>`)
	text := b.String()
	if defs.Len() > 0 {
		text = strings.Replace(text, ">", "><defs>"+defs.String()+`</defs>`, 1)
	}
	svg, err := ui.ParseSVG([]byte(text))
	if err != nil {
		return nil, nil
	}
	return svg, nil
}
