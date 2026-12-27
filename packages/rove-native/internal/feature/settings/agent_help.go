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
	askAgent(app, prompt, func(err error) {
		if err != nil {
			failed(err)
		}
	})
}

func askAgent(app *state.App, prompt string, done func(err error)) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		taskID, err := startAgentSession(ctx, app, prompt)
		app.Post(func() {
			done(err)
			if err == nil {
				app.Select(taskID)
				app.Page.Set("")
			}
		})
	}()
}

func startAgentSession(ctx context.Context, app *state.App, prompt string) (string, error) {
	var reply struct {
		TaskID string `json:"taskId"`
	}
	if err := app.Client.Request(ctx, "task.openScratch", map[string]any{}, &reply); err != nil {
		return "", err
	}
	if reply.TaskID == "" {
		return "", errors.New("task.openScratch returned no taskId")
	}
	args := map[string]any{"taskId": reply.TaskID, "kind": "engine"}
	if prompt != "" {
		args["prompt"] = prompt
	}
	return reply.TaskID, app.Client.Request(ctx, "tab.new", args, nil)
}
