package worktrees

import (
	"context"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type Row struct {
	Path           string `json:"path"`
	Branch         string `json:"branch"`
	Dirty          *bool  `json:"dirty"`
	RoveManaged    bool   `json:"roveManaged"`
	CreatedAtMs    int64  `json:"createdAtMs"`
	BranchOnRemote *bool  `json:"branchOnRemote"`
	Verdict        string `json:"verdict"`
	VerdictReason  string `json:"verdictReason"`
	TaskID         string `json:"taskId"`
}

type Project struct {
	Repo      string `json:"repo"`
	Worktrees []Row  `json:"worktrees"`
}

type residue struct {
	Path   string `json:"path"`
	Reason string `json:"reason"`
}

type removeReply struct {
	Removed bool     `json:"removed"`
	Residue *residue `json:"residue"`
}

type legacyTask struct {
	ID           string `json:"id"`
	Title        string `json:"title"`
	Repo         string `json:"repo"`
	WorktreePath string `json:"worktreePath"`
}

type confirmState struct {
	Active bool
	Kind   string
	Row    Row
	Force  bool
	Title  string
	Body   string
	Action string
	Danger bool
	Busy   bool
	Probe  landProbe
}

type Model struct {
	projects *ui.Signal[[]Project]
	loading  *ui.Signal[bool]
	loadErr  *ui.Signal[string]
	cursor   *ui.Signal[int]
	confirm  *ui.Signal[confirmState]
	legacy   *ui.Signal[[]legacyTask]
	busy     *ui.Signal[bool]

	loaded       bool
	legacyLoaded bool
	requesting   bool
	ctx          *ui.Context
	request      func(context.Context, string, any, any) error
	post         func(func())
}

var (
	modelsMu sync.Mutex
	models   = map[*state.App]*Model{}
)

func modelFor(app *state.App) *Model {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	if m := models[app]; m != nil {
		return m
	}
	m := &Model{
		projects: ui.NewSignalFunc([]Project(nil), func(a, b []Project) bool { return reflect.DeepEqual(a, b) }),
		loading:  ui.NewSignal(false),
		loadErr:  ui.NewSignal(""),
		cursor:   ui.NewSignal(0),
		confirm:  ui.NewSignalFunc(confirmState{}, func(a, b confirmState) bool { return reflect.DeepEqual(a, b) }),
		legacy:   ui.NewSignalFunc([]legacyTask(nil), func(a, b []legacyTask) bool { return reflect.DeepEqual(a, b) }),
		busy:     ui.NewSignal(false),
		request:  app.Client.Request,
		post:     app.Post,
	}
	models[app] = m
	return m
}

func errorText(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}

func fill(text string, kv ...string) string {
	pairs := make([]string, 0, len(kv))
	for i := 0; i+1 < len(kv); i += 2 {
		pairs = append(pairs, "{"+kv[i]+"}", kv[i+1])
	}
	return strings.NewReplacer(pairs...).Replace(text)
}

func joinFiles(files []string) string {
	if len(files) == 0 {
		return ""
	}
	if len(files) > 10 {
		return strings.Join(files[:10], ", ") + " (+" + strconv.Itoa(len(files)-10) + " more)"
	}
	return strings.Join(files, ", ")
}

func (m *Model) toast(msg string, isError bool) {
	if msg == "" || m.ctx == nil {
		return
	}
	toast := ui.Toast{ID: "worktrees", Title: msg}
	if isError {
		toast.Type = "error"
	}
	m.ctx.AddToast(toast)
}

func (m *Model) flatten() []Row {
	projects := m.projects.Get()
	var rows []Row
	for _, p := range projects {
		rows = append(rows, p.Worktrees...)
	}
	return rows
}

func (m *Model) ensure(app *state.App) {
	if m.loaded || m.requesting {
		return
	}
	m.reload(app)
}

func (m *Model) reload(app *state.App) {
	if m.requesting {
		return
	}
	m.requesting = true
	m.post(func() {
		m.loading.Set(true)
		m.loadErr.Set("")
	})
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		var local struct {
			Projects []Project `json:"projects"`
		}
		localErr := m.request(ctx, "worktrees.list", map[string]any{"network": false}, &local)
		if localErr == nil {
			m.post(func() {
				m.projects.Set(local.Projects)
				m.loading.Set(false)
				m.loaded = true
			})
		} else {
			m.post(func() {
				m.loading.Set(false)
				m.loadErr.Set(errorText(localErr))
			})
		}
		var full struct {
			Projects []Project `json:"projects"`
		}
		fullErr := m.request(ctx, "worktrees.list", map[string]any{"network": true}, &full)
		m.post(func() {
			m.requesting = false
			if fullErr == nil {
				m.projects.Set(full.Projects)
				m.loading.Set(false)
				m.loadErr.Set("")
				m.loaded = true
			} else if localErr != nil {
				m.loading.Set(false)
				m.loadErr.Set(errorText(fullErr))
			}
		})
	}()
	if !m.legacyLoaded {
		m.legacyLoaded = true
		m.loadLegacy(app)
	}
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

func (m *Model) loadLegacy(app *state.App) {
	if legacyDismissed() {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Tasks []legacyTask `json:"tasks"`
		}
		if err := m.request(ctx, "worktree.legacyAdopted", map[string]any{}, &reply); err != nil {
			return
		}
		m.post(func() { m.legacy.Set(reply.Tasks) })
	}()
}

func (m *Model) legacySummary(tasks []legacyTask) string {
	var lines []string
	for i, task := range tasks {
		if i == 6 {
			lines = append(lines, fill(i18n.Peek("worktrees.legacy.more"), "count", strconv.Itoa(len(tasks)-6)))
			break
		}
		name := task.Title
		repo := strings.TrimRight(task.Repo, `/\`)
		if idx := strings.LastIndexAny(repo, `/\`); idx >= 0 {
			repo = repo[idx+1:]
		}
		if repo != "" {
			name = repo + "/" + name
		}
		lines = append(lines, fill(i18n.Peek("worktrees.legacy.listItem"), "name", name))
	}
	return strings.Join(lines, "\n")
}

func (m *Model) legacyPrompt(tasks []legacyTask) string {
	var lines []string
	for _, task := range tasks {
		lines = append(lines, "- "+task.ID+" · "+task.Title+" · "+task.WorktreePath)
	}
	return fill(i18n.Peek("worktrees.legacy.prompt"), "list", strings.Join(lines, "\n"))
}

func (m *Model) legacyCleanup(app *state.App, tasks []legacyTask) {
	m.busy.Set(true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		var reply struct {
			TaskID string `json:"taskId"`
		}
		err := m.request(ctx, "worktree.legacyCleanup", map[string]any{
			"title":  i18n.Peek("worktrees.legacy.sessionTitle"),
			"prompt": m.legacyPrompt(tasks),
		}, &reply)
		m.post(func() {
			m.busy.Set(false)
			if err != nil {
				m.toast(fill(i18n.Peek("worktrees.legacy.failed"), "message", errorText(err)), true)
				return
			}
			m.legacy.Set(nil)
			if reply.TaskID != "" {
				app.Select(reply.TaskID)
				app.RefreshTasks()
				app.Page.Set("")
			}
		})
	}()
}

func (m *Model) cancelConfirm() {
	c := m.confirm.Get()
	if c.Busy {
		return
	}
	m.confirm.Set(confirmState{})
}

func (m *Model) requestDelete(row Row) {
	branch := row.Branch
	if branch == "" {
		branch = row.Path
	}
	m.confirm.Set(confirmState{
		Active: true,
		Kind:   "delete",
		Row:    row,
		Title:  i18n.Peek("worktrees.delete.confirmTitle"),
		Body:   fill(i18n.Peek("worktrees.delete.confirmBody"), "branch", branch),
		Action: i18n.Peek("worktrees.delete.button"),
		Danger: true,
	})
}

func dirtyReason(err error) string {
	msg := errorText(err)
	at := strings.Index(msg, "DIRTY_WORKTREE")
	if at < 0 {
		return ""
	}
	return strings.TrimSpace(strings.TrimPrefix(msg[at+len("DIRTY_WORKTREE"):], ":"))
}

func (m *Model) remove(app *state.App, row Row, force bool) {
	c := m.confirm.Get()
	c.Busy = true
	m.confirm.Set(c)
	m.busy.Set(true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
		defer cancel()
		var reply removeReply
		err := m.request(ctx, "worktrees.remove", map[string]any{
			"path": row.Path, "force": force,
		}, &reply)
		m.post(func() {
			m.busy.Set(false)
			if err != nil {
				if !force {
					if reason := dirtyReason(err); reason != "" {
						branch := row.Branch
						if branch == "" {
							branch = row.Path
						}
						body := fill(i18n.Peek("worktrees.delete.forceBody"), "branch", branch) + "\n\n" +
							fill(i18n.Peek("worktrees.delete.forceReason"), "reason", reason)
						m.confirm.Set(confirmState{
							Active: true,
							Kind:   "delete",
							Row:    row,
							Force:  true,
							Title:  i18n.Peek("worktrees.delete.forceTitle"),
							Body:   body,
							Action: i18n.Peek("worktrees.delete.button"),
							Danger: true,
						})
						return
					}
				}
				m.confirm.Set(confirmState{})
				m.toast(fill(i18n.Peek("worktrees.delete.failed"), "error", errorText(err)), true)
				return
			}
			m.confirm.Set(confirmState{})
			if reply.Residue != nil {
				m.toast(fill(i18n.Peek("worktrees.delete.residue"), "path", reply.Residue.Path, "reason", reply.Residue.Reason), true)
			}
			m.reload(app)
		})
	}()
}

func (m *Model) confirmAction(app *state.App) {
	c := m.confirm.Get()
	if !c.Active || c.Busy || m.busy.Peek() {
		return
	}
	switch c.Kind {
	case "delete":
		m.remove(app, c.Row, c.Force)
	case "land":
		m.land(app, c.Row, c.Probe)
	}
}

func ago(ms int64) string {
	if ms <= 0 {
		return ""
	}
	d := time.Since(time.UnixMilli(ms))
	if d < 0 {
		d = 0
	}
	switch {
	case d >= 365*24*time.Hour:
		return strconv.Itoa(int(d/(365*24*time.Hour))) + "y"
	case d >= 24*time.Hour:
		return strconv.Itoa(int(d/(24*time.Hour))) + "d"
	case d >= time.Hour:
		return strconv.Itoa(int(d/time.Hour)) + "h"
	case d >= time.Minute:
		return strconv.Itoa(int(d/time.Minute)) + "m"
	default:
		return strconv.Itoa(int(d/time.Second)) + "s"
	}
}
