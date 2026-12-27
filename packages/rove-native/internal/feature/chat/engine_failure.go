package chat

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

// startFailure is why an engine did not start, as the daemon read it.
type startFailure struct {
	Cause  string `json:"cause"`
	Engine string `json:"engine"`
	Fix    string `json:"fix"`
	Output string `json:"output"`
}

func parseStartFailure(raw string) (startFailure, bool) {
	var f startFailure
	err := json.Unmarshal([]byte(raw), &f)
	return f, err == nil && f.Cause != ""
}

var failureLines = map[string]string{
	"notInstalled": "rewind.failNotInstalled", "signIn": "rewind.failSignIn", "outdated": "rewind.failOutdated",
	"usageLimit": "rewind.failUsageLimit", "badCommand": "rewind.failBadCommand", "stopped": "rewind.failStopped",
}

var failureFixes = map[string]string{"notInstalled": "rewind.install", "signIn": "rewind.login", "outdated": "rewind.update"}

func (f startFailure) line() string {
	key, ok := failureLines[f.Cause]
	if !ok {
		key = "rewind.failSilent"
		if f.Output != "" {
			key = "rewind.failUnknown"
		}
	}
	return fmt.Sprintf(i18n.T(key), f.Engine)
}

// engineFailure names the failure and offers what gets past it. retry is nil
// when there is nothing to send again.
func engineFailure(app *state.App, m *Model, taskID, tabID string, f startFailure, busy *ui.Signal[bool], retry func()) {
	task, _ := m.taskRow(taskID)
	label := failureFixes[f.Cause]
	// A fix run here would not reach an engine on another machine.
	fixes := label != "" && f.Fix != "" && task.Machine == nil
	ui.Column().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Start)).Children(func() {
		ui.Text(f.line).Selectable().Style(
			s.FontSize(metaSize(app)), s.LineHeight(1.45), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Error }),
		)
		if f.Output != "" {
			ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(96)).Children(func() {
				ui.Text(f.Output).Selectable().Style(
					s.Font("monospace"), s.FontSize(metaSize(app)), s.LineHeight(1.45), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
		}
		ui.Row().Style(s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
			button := func(key, text string, tone kit.Tone, run func()) {
				kit.Button(app, kit.ButtonProps{Key: key, Label: func() string { return i18n.T(text) }, Tone: tone, OnClick: run})
			}
			if fixes {
				kit.Button(app, kit.ButtonProps{
					Key: "chat-failure-fix", Label: func() string { return i18n.T(label) }, Tone: kit.Primary,
					OnClick: func() { runInShell(app, f.Fix) },
				}).Tooltip(f.Fix)
			}
			if f.Cause == "badCommand" {
				button("chat-failure-command", "rewind.editCommand", kit.Primary, func() { welcomeOpenSettings(app, "engines") })
			}
			if retry != nil {
				kit.Button(app, kit.ButtonProps{
					Key: "chat-failure-retry", Tone: kit.PrimaryIf(f.Cause == "unknown" || f.Cause == "stopped"),
					Label: func() string {
						switch {
						case busy.Get():
							return i18n.T("rewind.retrying")
						case f.Cause == "stopped":
							return i18n.T("rewind.resume")
						}
						return i18n.T("rewind.retry")
					},
					Disabled: func() bool { return busy.Get() },
					OnClick:  retry,
				})
			}
			button("chat-failure-handoff", "rewind.continueEngine", kit.PrimaryIf(f.Cause == "usageLimit"), func() { app.OpenHandoff(taskID, tabID) })
			if f.Cause != "badCommand" && f.Cause != "stopped" && !fixes {
				button("chat-failure-settings", "rewind.engineSettings", kit.Neutral, func() { welcomeOpenSettings(app, "engines") })
			}
		})
	})
}

// runInShell runs a command in a new scratch shell and shows it.
func runInShell(app *state.App, command string) {
	req, c := welcomeRequest, ui.Current()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var opened struct {
			TaskID string `json:"taskId"`
		}
		err := req(app, ctx, "task.openScratch", map[string]any{}, &opened)
		if err == nil && opened.TaskID != "" {
			err = req(app, ctx, "tab.new", map[string]any{
				"taskId": opened.TaskID, "kind": "shell", "own": true, "type": command,
			}, &struct{}{})
		}
		app.Post(func() {
			if err != nil {
				kit.ToastError(c, err)
				return
			}
			if opened.TaskID == "" {
				return
			}
			app.Select(opened.TaskID)
			app.RefreshTasks()
		})
	}()
}
