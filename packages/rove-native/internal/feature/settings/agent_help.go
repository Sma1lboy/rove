package settings

import (
	"context"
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
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var reply struct {
			TaskID string `json:"taskId"`
		}
		err := app.Client.Request(ctx, "task.openScratch", map[string]any{}, &reply)
		if err == nil && reply.TaskID == "" {
			err = errors.New("task.openScratch returned no task")
		}
		if err == nil {
			args := map[string]any{"taskId": reply.TaskID, "kind": "engine"}
			if prompt != "" {
				args["prompt"] = prompt
			}
			err = app.Client.Request(ctx, "tab.new", args, nil)
		}
		app.Post(func() {
			if err != nil {
				failed(err)
				return
			}
			app.Select(reply.TaskID)
			app.Page.Set("")
		})
	}()
}
