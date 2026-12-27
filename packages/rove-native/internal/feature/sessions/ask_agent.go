package sessions

import (
	"rove-native/internal/kit"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

// composer is the chat composer's handle, captured by an empty ComposerArea: asking the agent puts the prompt there unsent.
var composer feature.ComposerHandle

func registerComposerBridge(r *feature.Registry) {
	r.AddComposerArea(feature.ComposerArea{
		ID: "sessions.composer",
		View: func(_ *state.App, h feature.ComposerHandle) {
			composer = h
			ui.Box()
		},
	})
}

func askAgent(app *state.App, taskID, kind string) {
	app.Select(taskID)
	go func() {
		var reply struct {
			Prompt string `json:"prompt"`
		}
		err := kit.Call(app, 20*time.Second, "task.prompt", map[string]any{"taskId": taskID, "kind": kind}, &reply)
		app.Post(func() {
			switch {
			case err != nil:
				toast(app, "error", kit.ErrorText(err))
			case reply.Prompt == "" || composer.SetDraftFor == nil || composer.DraftFor == nil:
				toast(app, "error", i18n.Peek("sessions.stripNoEngine"))
			default:
				text := reply.Prompt
				if have := composer.DraftFor(taskID); strings.TrimSpace(have) != "" {
					text = strings.TrimRight(have, "\n") + "\n" + text
				}
				composer.SetDraftFor(taskID, text)
				toast(app, "", i18n.Peek("sessions.stripFilled"))
			}
		})
	}()
}
