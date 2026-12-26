package sessions

import (
	"context"
	"fmt"
	"log"
	"maps"
	"strings"
	"time"
	"unicode"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/state"
)

type engineIcons map[string]*ui.SVG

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

type rawEnginesReply struct {
	Engines []struct {
		ID   string         `json:"id"`
		Icon *rawEngineIcon `json:"icon"`
	} `json:"engines"`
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

func watchEngines(app *state.App) *ui.Signal[engineIcons] {
	sig := ui.NewSignalFunc(engineIcons{}, func(a, b engineIcons) bool {
		return maps.EqualFunc(a, b, func(x, y *ui.SVG) bool { return x == y })
	})
	app.Client.OnOpen(func() {
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			defer cancel()
			var reply rawEnginesReply
			if err := app.Client.Request(ctx, "engines.list", map[string]any{"all": true}, &reply); err != nil {
				log.Printf("[rove-native] engines.list: %v", err)
				return
			}
			icons := make(engineIcons, len(reply.Engines))
			for _, engine := range reply.Engines {
				if svg := parseEngineIcon(engine.Icon); svg != nil && engine.ID != "" {
					icons[engine.ID] = svg
				}
			}
			app.Post(func() { sig.Set(icons) })
		}()
	})
	return sig
}

func engineBadge(app *state.App, icons engineIcons, engine *bridge.Engine) ui.Element {
	if engine == nil || (engine.ID == "" && engine.Name == "") {
		return ui.Box().Style(s.Width(16), s.Height(16))
	}
	var svg *ui.SVG
	if engine.ID != "" {
		svg = icons[engine.ID]
	}
	if svg != nil {
		return ui.Icon(svg).Style(s.Width(16), s.Height(16))
	}
	name := strings.TrimSpace(engine.Name)
	if name == "" {
		name = strings.TrimSpace(engine.ID)
	}
	letter := "?"
	for _, r := range name {
		letter = string(unicode.ToUpper(r))
		break
	}
	return ui.Box().Style(
		s.Width(16), s.Height(16), s.Radius(4), s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().LineActive }),
		s.Align(s.Center), s.Justify(s.Center),
	).Children(func() {
		ui.Text(letter).Style(
			s.Font("monospace"), s.FontWeight(s.Bold), s.FontSize(9),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	})
}
