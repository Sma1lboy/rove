package files

import (
	"context"
	"errors"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/archiveflow"
	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
)

func (m *Model) mergePR(task bridge.TaskRow) {
	pr := task.PR
	if pr == nil || pr.URL == "" || pr.HeadSha == "" {
		return
	}
	app, url, headSha, taskID := m.app, pr.URL, pr.HeadSha, task.ID
	number, base := "?", pr.BaseRef
	if pr.Number != nil && *pr.Number > 0 {
		number = strconv.Itoa(*pr.Number)
	}
	if base == "" {
		base = "?"
	}
	text := func(key string, kv ...string) string {
		out := strings.NewReplacer("{number}", number, "{base}", base).Replace(i18n.Peek("files.mergePr." + key))
		for i := 0; i+1 < len(kv); i += 2 {
			out = strings.ReplaceAll(out, "{"+kv[i]+"}", kv[i+1])
		}
		return out
	}
	body := []string{text("body", "head", headSha[:min(len(headSha), 8)])}
	if host := prCodeHost(task); host != "" {
		body = append(body, text("there", "host", host, "repo", filepath.Base(task.Repo)))
	}
	if prDirty(task) || prHeadDiffers(task) {
		body = append(body, text("localWork"))
	}
	var outcome string
	archiveflow.Confirm(app, archiveflow.Spec{
		Title: text("title"),
		Body:  strings.Join(body, "\n\n"),
		Label: i18n.Peek("files.stripMerge"),
		Run: func(bool) error {
			var res struct {
				Outcome string `json:"outcome"`
				Detail  string `json:"detail"`
			}
			ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
			defer cancel()
			if err := app.Client.Request(ctx, "pr.merge", map[string]any{"taskId": taskID, "url": url, "headSha": headSha}, &res); err != nil {
				return err
			}
			if res.Outcome == "failed" {
				return errors.New(res.Detail)
			}
			outcome = res.Outcome
			return nil
		},
		ErrText: func(err error) string { return text("failed", "detail", archiveflow.ErrorText(err)) },
		Done: func() {
			switch outcome {
			case "moved", "notReady":
				archiveflow.Toast(ui.Toast{ID: "merge-pr", Type: "error", Title: text(outcome)})
			case "queued":
				archiveflow.Toast(ui.Toast{ID: "merge-pr", Title: text("queued")})
			case "merged":
				archiveflow.Toast(ui.Toast{
					ID: "merge-pr", Title: text("merged"), Timeout: 8 * time.Second,
					Action:   i18n.Peek("files.stripArchive"),
					OnAction: func() { archiveflow.Open(app, taskID) },
				})
			}
		},
	})
}
