package icons

import (
	"fmt"
	"strings"

	"github.com/egoist/mygo/ui"
)

type EngineIcon struct {
	SVG *ui.SVG
	Img ui.ImageSource
}

type RawEnginePath struct {
	D       string    `json:"d"`
	Fill    string    `json:"fill"`
	EvenOdd bool      `json:"evenodd"`
	Plate   bool      `json:"plate"`
	Fade    []float64 `json:"fade"`
}

type RawEngineIcon struct {
	ViewBox string          `json:"viewBox"`
	Image   string          `json:"image"`
	Paths   []RawEnginePath `json:"paths"`
}

func ParseEngineIcon(icon *RawEngineIcon) EngineIcon {
	if icon == nil {
		return EngineIcon{}
	}
	if icon.Image != "" {
		if img, err := DecodeDataURL(icon.Image); err == nil {
			return EngineIcon{Img: img}
		}
	}
	if len(icon.Paths) == 0 {
		return EngineIcon{}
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
			fmt.Fprintf(&defs, `<stop offset="0" stop-color="%s"/><stop offset="1" stop-color="%s" stop-opacity="0"/></linearGradient>`, fill, fill)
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
	if svg, err := ui.ParseSVG([]byte(text)); err == nil {
		return EngineIcon{SVG: svg}
	}
	return EngineIcon{}
}
