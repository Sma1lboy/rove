package sessions

import (
	"encoding/json"
	"log"
	"maps"
	"os"
	"path/filepath"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/statusdots"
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
	// The first engines.list of a connection probes every engine, so the last
	// reply is kept on disk, as rove-web keeps it.
	cache := ""
	if app.StateDir != "" {
		cache = filepath.Join(app.StateDir, "engines.json")
	}
	if raw, err := os.ReadFile(cache); err == nil {
		sig.Set(parseEngineIcons(raw))
	}
	app.Client.OnOpen(func() {
		go func() {
			var raw json.RawMessage
			if err := kit.Call(app, 20*time.Second, "engines.list", map[string]any{"all": true}, &raw); err != nil {
				log.Printf("[rove-native] engines.list: %v", err)
				return
			}
			all := parseEngineIcons(raw)
			app.Post(func() { sig.Set(all) })
			if cache != "" {
				if err := os.WriteFile(cache, raw, 0o600); err != nil {
					log.Printf("[rove-native] engines cache: %v", err)
				}
			}
		}()
	})
	return sig
}

// statusEngineMark is the engine icon that carries the session's state.
func statusEngineMark(app *state.App, icons engineIcons, engine *bridge.Engine, look Look) {
	color := func() s.Color {
		p := app.Palette.Get()
		if look == LookIdle {
			return p.Muted
		}
		return statusdots.Color(p, look)
	}
	glyph := map[Look]string{LookWaiting: "?", LookPaused: "‖", LookError: "!"}[look]
	if glyph == "" {
		engineBadge(app, icons, engine, false).Style(s.TextColor(color))
		return
	}
	ui.Text(glyph).Style(
		s.Width(16), s.NoShrink(true), s.TextAlign(s.Center), s.Font(theme.MonoFont),
		s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Semibold), s.TextColor(color),
	)
}

func parseEngineIcons(raw []byte) engineIcons {
	var reply rawEnginesReply
	if err := json.Unmarshal(raw, &reply); err != nil {
		log.Printf("[rove-native] engines.list: %v", err)
	}
	all := make(engineIcons, len(reply.Engines))
	for _, engine := range reply.Engines {
		icon := icons.ParseEngineIcon(engine.Icon)
		if engine.ID != "" && (icon.SVG != nil || icon.Img != nil) {
			all[engine.ID] = icon
		}
	}
	return all
}

func engineBadge(app *state.App, icons engineIcons, engine *bridge.Engine, blank bool) ui.Element {
	if blank || engine == nil || engine.ID == "" || len(icons) == 0 {
		return ui.Box().Style(s.Width(16), s.Height(16), s.NoShrink(true))
	}
	return kit.EngineMark(app, icons[engine.ID], engine.Name, engine.ID, 16)
}
