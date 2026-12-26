package composer

import (
	"fmt"
	"strings"

	"github.com/egoist/mygo/ui"
)

type rawEnginePath struct {
	D       string    `json:"d"`
	Fill    string    `json:"fill"`
	EvenOdd bool      `json:"evenodd"`
	Plate   bool      `json:"plate"`
	Fade    []float64 `json:"fade"`
}

type rawEngineIcon struct {
	ViewBox string          `json:"viewBox"`
	Image   string          `json:"image"`
	Paths   []rawEnginePath `json:"paths"`
}

func parseEngineIcon(icon *rawEngineIcon) *ui.SVG {
	if icon == nil || len(icon.Paths) == 0 {
		return nil
	}
	viewBox := icon.ViewBox
	if viewBox == "" {
		viewBox = "0 0 24 24"
	}
	var b strings.Builder
	fmt.Fprintf(&b, `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="%s">`, viewBox)
	for _, p := range icon.Paths {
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
		fmt.Fprintf(&b, `<path d="%s" fill="%s"%s/>`, p.D, fill, rule)
	}
	b.WriteString(`</svg>`)
	svg, err := ui.ParseSVG([]byte(b.String()))
	if err != nil {
		return nil
	}
	return svg
}
