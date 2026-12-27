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

// OpenNewSessionFor starts where the task is: its project and computer, or no project.
func OpenNewSessionFor(app *state.App, taskID string) {
	seed := state.NewSessionSeed{Ungrouped: true}
	for _, t := range app.Tasks.Peek() {
		if t.ID == taskID && !t.NoProject && t.Connector != "bot" {
			seed = state.NewSessionSeed{Repo: t.Repo}
			if t.Machine != nil {
				seed.Machine = t.Machine.ID
			}
		}
	}
	OpenNewSession(app, seed)
}
