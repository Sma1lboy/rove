package settings

import (
	"context"
	"time"

	"rove-native/internal/state"
)

func openAgentSession(app *state.App, prompt string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var reply struct {
			TaskID string `json:"taskId"`
		}
		if err := app.Client.Request(ctx, "task.openScratch", map[string]any{}, &reply); err != nil || reply.TaskID == "" {
			return
		}
		args := map[string]any{"taskId": reply.TaskID, "kind": "engine"}
		if prompt != "" {
			args["prompt"] = prompt
		}
		if err := app.Client.Request(ctx, "tab.new", args, nil); err != nil {
			return
		}
		app.Post(func() { app.Select(reply.TaskID) })
	}()
}
