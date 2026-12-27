package sessions

import "rove-native/internal/state"

func allTasks(app *state.App) []state.Task {
	p := app.Payload.Peek()
	out := make([]state.Task, 0, len(p.Tasks)+len(p.Archived))
	return append(append(out, p.Tasks...), p.Archived...)
}

func findTask(app *state.App, id string) (state.Task, bool) {
	for _, t := range allTasks(app) {
		if t.ID == id {
			return t, true
		}
	}
	return state.Task{}, false
}
