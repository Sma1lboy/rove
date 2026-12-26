package sessions

import (
	"context"
	"log"
	"maps"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type engineIcon = icons.EngineIcon

type engineIcons map[string]engineIcon

type rawEnginesReply struct {
	Engines []struct {
		ID   string               `json:"id"`
		Name string               `json:"name"`
		Icon *icons.RawEngineIcon `json:"icon"`
	} `json:"engines"`
}

func watchEngines(app *state.App) *ui.Signal[engineIcons] {
	sig := ui.NewSignalFunc(engineIcons{}, func(a, b engineIcons) bool {
		return maps.EqualFunc(a, b, func(x, y engineIcon) bool { return x.SVG == y.SVG && x.Img == y.Img })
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
				icon := icons.ParseEngineIcon(engine.Icon)
				if engine.ID != "" && (icon.SVG != nil || icon.Img != nil) {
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
	if icon.Img != nil {
		src := icon.Img
		return ui.Image(func() ui.ImageSource { return src }).Fit(ui.Contain).Style(s.Width(16), s.Height(16), s.NoShrink(true))
	}
	if icon.SVG != nil {
		return ui.Image(icon.SVG).Fit(ui.Contain).Style(
			s.Width(16), s.Height(16), s.NoShrink(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	}
	return ui.Box().Style(s.Width(16), s.Height(16), s.NoShrink(true))
}

func engineSeedBadge(app *state.App, name, id string) ui.Element {
	sz := theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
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
				s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.FontWeight(s.Bold), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
	})
}
