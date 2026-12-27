package bots

import "rove-native/internal/state"

func OpenBot(app *state.App, id string) {
	if app.Page.Peek() == "" && app.Selected.Peek() == id && app.RightPanel.Peek() == "bot" {
		app.RightPanel.Set("")
		return
	}
	app.Select(id)
	app.Page.Set("")
	app.RightPanel.Set("bot")
}

func OpenNewConversation(app *state.App, id string) {
	openNewConversation(app, modelFor(app), id)
}

func OpenNewGroup(app *state.App) {
	m := modelFor(app)
	var picked []string
	if id := app.Selected.Peek(); app.Page.Peek() == "" && id != "" {
		picked = []string{id}
	}
	m.GroupID.Set("")
	m.NewConvOpen.Set(false)
	app.Page.Set("bots")
	openGroupDialog(app, m, "", picked)
}
