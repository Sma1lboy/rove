package worktrees

import (
	"context"
	"os"
	"path/filepath"
	"rove-native/internal/kit"
	"strconv"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/landflow"
	"rove-native/internal/state"
)

const legacyListed = 6

type legacyTask struct {
	ID           string `json:"id"`
	Title        string `json:"title"`
	Repo         string `json:"repo"`
	WorktreePath string `json:"worktreePath"`
}

func legacyMount(app *state.App, _ *feature.Registry) {
	m := modelFor(app)
	c := ui.Current()
	if c != nil {
		m.ctx = c
		ui.Watch(func() state.ConnStatus { return app.Conn.Get().Status }, func(status, _ state.ConnStatus) {
			if status == state.Open && !m.legacyAsked {
				c.After(2*time.Second, func() { m.askLegacy() })
			}
		})
	}
	legacyDialog(app, m)
}

func dismissalFile() (string, error) {
	if dir := os.Getenv("ROVE_NATIVE_STATE_DIR"); dir != "" {
		return filepath.Join(dir, "legacy-adopt-dismissed"), nil
	}
	dir, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "rove-native", "legacy-adopt-dismissed"), nil
}

func legacyDismissed() bool {
	path, err := dismissalFile()
	if err != nil {
		return false
	}
	data, err := os.ReadFile(path)
	return err == nil && strings.TrimSpace(string(data)) == "1"
}

func dismissLegacy() {
	path, err := dismissalFile()
	if err != nil {
		return
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return
	}
	_ = os.WriteFile(path, []byte("1"), 0o644)
}

func (m *Model) askLegacy() {
	if m.legacyAsked || legacyDismissed() {
		return
	}
	m.legacyAsked = true
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Tasks []legacyTask `json:"tasks"`
		}
		if err := m.request(ctx, "worktree.legacyAdopted", map[string]any{}, &reply); err != nil || len(reply.Tasks) == 0 {
			return
		}
		m.post(func() {
			m.legacy.Set(reply.Tasks)
			m.legacyOn.Set(true)
		})
	}()
}

func legacySummary(tasks []legacyTask) string {
	var lines []string
	for _, task := range tasks[:min(len(tasks), legacyListed)] {
		repo := strings.TrimRight(task.Repo, `/\`)
		repo = repo[strings.LastIndexAny(repo, `/\`)+1:]
		lines = append(lines, "  "+repo+"/"+task.Title)
	}
	if len(tasks) > legacyListed {
		lines = append(lines, "  "+tf("worktrees.legacy.more", "count", strconv.Itoa(len(tasks)-legacyListed)))
	}
	return strings.Join(lines, "\n")
}

func legacyPrompt(tasks []legacyTask) string {
	var lines []string
	for _, task := range tasks {
		lines = append(lines, "- "+task.ID+" · "+task.Title+" · "+task.WorktreePath)
	}
	return landflow.Fill("worktrees.legacy.prompt", "list", strings.Join(lines, "\n"))
}

func (m *Model) legacyCleanup(app *state.App) {
	if m.legacyBusy.Peek() {
		return
	}
	m.legacyBusy.Set(true)
	m.legacyErr.Set("")
	args := map[string]any{
		"title":  i18n.Peek("worktrees.legacy.sessionTitle"),
		"prompt": legacyPrompt(m.legacy.Peek()),
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		var reply struct {
			TaskID string `json:"taskId"`
		}
		err := m.request(ctx, "worktree.legacyCleanup", args, &reply)
		m.post(func() {
			m.legacyBusy.Set(false)
			if err != nil {
				m.legacyErr.Set(landflow.Fill("worktrees.legacy.failed", "message", kit.ErrorText(err)))
				return
			}
			m.legacyOn.Set(false)
			if reply.TaskID != "" {
				app.Select(reply.TaskID)
				app.RefreshTasks()
				app.Page.Set("")
			}
		})
	}()
}

func legacyDialog(app *state.App, m *Model) {
	title := func() string {
		return tf("worktrees.legacy.title", "count", strconv.Itoa(len(m.legacy.Get())))
	}
	dialog(app, m.legacyOn, "worktrees-legacy-dialog", title, func() {
		ui.Text(func() string {
			return tf("worktrees.legacy.body", "list", legacySummary(m.legacy.Get()))
		}).Style(bodyStyle(app))
		errorLine(app, m.legacyErr.Get)
		actions(func() {
			kit.Button(app, kit.ButtonProps{Key: "worktrees-legacy-never", Label: label("worktrees.legacy.never"), OnClick: func() {
				dismissLegacy()
				m.legacyOn.Set(false)
			}})
			kit.Button(app, kit.ButtonProps{Key: "worktrees-legacy-later", Label: label("worktrees.legacy.later"), OnClick: func() { m.legacyOn.Set(false) }})
			kit.Button(app, kit.ButtonProps{
				Key: "worktrees-legacy-clean", Label: label("worktrees.legacy.clean"), Tone: kit.Primary,
				Disabled: m.legacyBusy.Get, OnClick: func() { m.legacyCleanup(app) },
			}).AutoFocus().OnKey(landflow.HeldEnter)
		})
	})
}
