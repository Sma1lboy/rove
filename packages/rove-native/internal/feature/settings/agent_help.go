package settings

import (
	"errors"
	"time"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func openAgentSession(app *state.App, prompt string) {
	openAgentSessionThen(app, prompt, func(error) {
		if m := modelOf(app); m != nil {
			kit.Toast(m.ctx, "error", i18n.Peek("settings.appearance.themeAgentFailed"))
		}
	})
}

func openAgentSessionThen(app *state.App, prompt string, failed func(error)) {
	askAgent(app, prompt, func(err error) {
		if err != nil {
			failed(err)
		}
	})
}

func askAgent(app *state.App, prompt string, done func(err error)) {
	go func() {
		taskID, err := startAgentSession(app, prompt)
		app.Post(func() {
			done(err)
			if err == nil {
				app.Select(taskID)
				app.Page.Set("")
			}
		})
	}()
}

func startAgentSession(app *state.App, prompt string) (string, error) {
	var reply struct {
		TaskID string `json:"taskId"`
	}
	if err := kit.Call(app, 20*time.Second, "task.openScratch", map[string]any{}, &reply); err != nil {
		return "", err
	}
	if reply.TaskID == "" {
		return "", errors.New("task.openScratch returned no taskId")
	}
	args := map[string]any{"taskId": reply.TaskID, "kind": "engine"}
	if prompt != "" {
		args["prompt"] = prompt
	}
	return reply.TaskID, kit.Call(app, 20*time.Second, "tab.new", args, nil)
}
