package sessions

import (
	"context"
	"fmt"
	"log"
	"maps"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

type engineIcon struct {
	svg *ui.SVG
	img ui.ImageSource
}

type engineIcons map[string]engineIcon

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
		Name string         `json:"name"`
		Icon *rawEngineIcon `json:"icon"`
	} `json:"engines"`
}

func parseEngineIcon(icon *rawEngineIcon) engineIcon {
	if icon == nil {
		return engineIcon{}
	}
	if icon.Image != "" {
		if img, err := icons.DecodeDataURL(icon.Image); err == nil {
			return engineIcon{img: img}
		}
	}
	if len(icon.Paths) == 0 {
		return engineIcon{}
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
		return engineIcon{svg: svg}
	}
	return engineIcon{}
}

func watchEngines(app *state.App) *ui.Signal[engineIcons] {
	sig := ui.NewSignalFunc(engineIcons{}, func(a, b engineIcons) bool {
		return maps.EqualFunc(a, b, func(x, y engineIcon) bool { return x.svg == y.svg && x.img == y.img })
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
			all := make(engineIcons, len(reply.Engines))
			for _, engine := range reply.Engines {
				icon := parseEngineIcon(engine.Icon)
				if engine.ID != "" && (icon.svg != nil || icon.img != nil) {
					all[engine.ID] = icon
				}
			}
			app.Post(func() { sig.Set(all) })
		}()
	})
	return sig
}

func engineBadge(app *state.App, icons engineIcons, engine *bridge.Engine, blank bool) ui.Element {
	if blank || engine == nil || engine.ID == "" {
		return ui.Box().Style(s.Width(16), s.Height(16), s.NoShrink(true))
	}
	icon, ok := icons[engine.ID]
	if !ok {
		return engineSeedBadge(app, engine.Name, engine.ID)
	}
	if icon.img != nil {
		src := icon.img
		return ui.Image(func() ui.ImageSource { return src }).Fit(ui.Contain).Style(s.Width(16), s.Height(16), s.NoShrink(true))
	}
	if icon.svg != nil {
		return ui.Image(icon.svg).Fit(ui.Contain).Style(
			s.Width(16), s.Height(16), s.NoShrink(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	}
	return ui.Box().Style(s.Width(16), s.Height(16), s.NoShrink(true))
}

func engineSeedBadge(app *state.App, name, id string) ui.Element {
	seed := strings.TrimSpace(name)
	if seed == "" {
		seed = strings.TrimSpace(id)
	}
	letter := ""
	for _, r := range seed {
		letter = strings.ToUpper(string(r))
		break
	}
	if letter == "" {
		return ui.Box().Style(s.Width(16), s.Height(16), s.NoShrink(true))
	}
	return ui.Box().Style(s.Width(16), s.Height(16), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
		ui.Box().Style(
			s.Width(15), s.Height(15), s.Radius(4),
			s.BorderWidth(1.5), s.BorderColor(func() s.Color { return app.Palette.Get().Accent }),
			s.Align(s.Center), s.Justify(s.Center),
		).Children(func() {
			ui.Text(letter).Style(
				s.Font("monospace"), s.FontSize(9), s.FontWeight(s.Bold), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
	})
}
