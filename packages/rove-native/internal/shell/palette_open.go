package shell

import (
	"context"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/feature/sessions"
	wksp "rove-native/internal/feature/workspace"
	"rove-native/internal/i18n"
	"rove-native/internal/keys"
	"rove-native/internal/state"
)

func openPaletteItem(app *state.App, reg *feature.Registry, ctx *ui.Context, surface keys.Surface, item paletteItem) {
	fail := func(key string) { ctx.AddToast(ui.Toast{ID: "palette", Type: "error", Title: i18n.Peek(key)}) }
	app.PaletteOpen.Set(false)
	app.Post(func() {
		switch item.kind {
		case paletteCommand:
			if store := keys.For(app); store != nil && surface != keys.SurfaceNone {
				store.SetSurface(surface)
			}
			if !keys.Run(app, reg, item.id, "") {
				fail("shell.paletteUnavailable")
			}
		case palettePage:
			app.Page.Set(item.id)
		case paletteArchive:
			sessions.OpenProject(app, "")
		case paletteMachines:
			feature.OpenConnectors(app, "machines")
		case paletteReport:
			reportProblem(app, func() { fail("shell.paletteReportFailed") })
		case paletteTask, paletteHit:
			if item.archived {
				sessions.OpenProject(app, "")
				return
			}
			app.Select(item.id)
			if item.tabID != "" {
				wksp.SelectTab(app, reg, item.id, item.tabID)
			}
			app.Post(func() { keys.FocusSurface(app, keys.SurfaceWorkspace) })
		}
	})
}

func reportProblem(app *state.App, failed func()) {
	prompt := i18n.Peek("shell.paletteReportPrompt")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()
		var made struct {
			TaskID string `json:"taskId"`
		}
		err := app.Client.Request(ctx, "task.openScratch", map[string]any{}, &made)
		if err == nil {
			err = app.Client.Request(ctx, "tab.new", map[string]any{"taskId": made.TaskID, "kind": "engine", "prompt": prompt}, nil)
		}
		app.Post(func() {
			if err != nil {
				failed()
				return
			}
			app.Select(made.TaskID)
		})
	}()
}
