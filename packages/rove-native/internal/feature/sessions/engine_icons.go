package sessions

import (
	"log"
	"maps"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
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
			var reply rawEnginesReply
			if err := kit.Call(app, 20*time.Second, "engines.list", map[string]any{"all": true}, &reply); err != nil {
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
	if blank || engine == nil || engine.ID == "" || len(icons) == 0 {
		return ui.Box().Style(s.Width(16), s.Height(16), s.NoShrink(true))
	}
	return kit.EngineMark(app, icons[engine.ID], engine.Name, engine.ID, 16)
}
