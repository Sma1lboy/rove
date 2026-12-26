package bots

import "rove-native/internal/state"

func OpenBot(app *state.App, id string) {
	m := modelFor(app)
	m.NewForm.Set(false)
	m.GroupFormOpen.Set(false)
	m.GroupID.Set("")
	m.Selected.Set(id)
	app.Page.Set("bots")
}

func OpenNewConversation(app *state.App, id string) {
	m := modelFor(app)
	m.NewForm.Set(false)
	m.GroupFormOpen.Set(false)
	m.GroupID.Set("")
	m.Selected.Set(id)
	app.Page.Set("bots")
	bot := Task{ID: id}
	for _, task := range m.Payload.Peek().Tasks {
		if task.ID == id {
			bot = task
			break
		}
	}
	m.OpenNewConv(bot)
}

func OpenNewGroup(app *state.App) {
	m := modelFor(app)
	m.NewForm.Set(false)
	m.Selected.Set("")
	m.GroupID.Set("")
	app.Page.Set("bots")
	m.OpenGroupForm("")
}
