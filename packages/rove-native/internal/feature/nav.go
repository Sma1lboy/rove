package feature

import "rove-native/internal/state"

func OpenConnectors(app *state.App, id string) {
	app.ConnectorFocus.Set(id)
	app.Page.Set("connectors")
}

func OpenMods(app *state.App, plugin string) {
	app.ModFocus.Set(plugin)
	app.Page.Set("mods")
}

func OpenNewSession(app *state.App, seed state.NewSessionSeed) {
	app.NewSessionSeed.Set(seed)
	app.Page.Set("new-session")
}
