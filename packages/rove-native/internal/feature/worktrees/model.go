package worktrees

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"rove-native/internal/kit"
	"slices"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/landflow"
	"rove-native/internal/state"
)

const freshFor = 15 * time.Second

type Row struct {
	Path           string  `json:"path"`
	Branch         string  `json:"branch"`
	Dirty          *bool   `json:"dirty"`
	RoveManaged    bool    `json:"roveManaged"`
	CreatedAtMs    float64 `json:"createdAtMs"`
	BranchOnRemote *bool   `json:"branchOnRemote"`
	Verdict        string  `json:"verdict"`
	VerdictReason  string  `json:"verdictReason"`
	TaskID         string  `json:"taskId"`
}

type Project struct {
	Repo      string `json:"repo"`
	Worktrees []Row  `json:"worktrees"`
}

type removeReply struct {
	Residue *struct {
		Path   string `json:"path"`
		Reason string `json:"reason"`
	} `json:"residue"`
}

type confirmState struct {
	Row    Row
	Force  bool
	Busy   bool
	Reason string
	Err    string
}

type Model struct {
	projects  *ui.Signal[[]Project]
	listed    *ui.Signal[bool]
	stale     *ui.Signal[bool]
	loadErr   *ui.Signal[string]
	cursor    *ui.Signal[int]
	removing  *ui.Signal[[]string]
	confirm   *ui.Signal[confirmState]
	confirmOn *ui.Signal[bool]

	legacy     *ui.Signal[[]legacyTask]
	legacyOn   *ui.Signal[bool]
	legacyBusy *ui.Signal[bool]
	legacyErr  *ui.Signal[string]

	gen, fullGen, confirmGen int
	cacheFile                string
	listedAt                 time.Time
	legacyAsked              bool
	ctx                      *ui.Context
	request                  func(context.Context, string, any, any) error
	post                     func(func())
}

var (
	modelsMu sync.Mutex
	models   = map[*state.App]*Model{}
)

func equal[T any](a, b T) bool { return reflect.DeepEqual(a, b) }

func modelFor(app *state.App) *Model {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	if m := models[app]; m != nil {
		return m
	}
	m := &Model{
		projects:   ui.NewSignalFunc([]Project(nil), equal[[]Project]),
		listed:     ui.NewSignal(false),
		stale:      ui.NewSignal(false),
		loadErr:    ui.NewSignal(""),
		cursor:     ui.NewSignal(0),
		removing:   ui.NewSignalFunc([]string(nil), equal[[]string]),
		confirm:    ui.NewSignalFunc(confirmState{}, equal[confirmState]),
		confirmOn:  ui.NewSignal(false),
		legacy:     ui.NewSignalFunc([]legacyTask(nil), equal[[]legacyTask]),
		legacyOn:   ui.NewSignal(false),
		legacyBusy: ui.NewSignal(false),
		legacyErr:  ui.NewSignal(""),
		request:    app.Client.Request,
		post:       app.Post,
	}
	models[app] = m
	return m
}

func tf(key string, kv ...string) string {
	_ = i18n.T(key)
	return landflow.Fill(key, kv...)
}

func (m *Model) toast(msg string, kind string) { kit.Toast(m.ctx, kind, msg) }

func (m *Model) visible() []Project {
	projects, removing := m.projects.Get(), m.removing.Get()
	if len(removing) == 0 {
		return projects
	}
	out := make([]Project, len(projects))
	for i, p := range projects {
		out[i] = Project{Repo: p.Repo}
		for _, row := range p.Worktrees {
			if !slices.Contains(removing, row.Path) {
				out[i].Worktrees = append(out[i].Worktrees, row)
			}
		}
	}
	return out
}

func (m *Model) rows() []Row {
	var rows []Row
	for _, p := range m.visible() {
		rows = append(rows, p.Worktrees...)
	}
	return rows
}

func (m *Model) at() int {
	return max(0, min(m.cursor.Get(), len(m.rows())-1))
}

func (m *Model) fresh() bool {
	return !m.listedAt.IsZero() && time.Since(m.listedAt) < freshFor
}

// saveList keeps the last full listing, so the page opens on it after a restart.
func saveList(file string, projects []Project) {
	if file == "" {
		return
	}
	if data, err := json.Marshal(projects); err == nil {
		_ = os.WriteFile(file, data, 0o600)
	}
}

func (m *Model) recall(stateDir string) {
	if m.cacheFile != "" || stateDir == "" {
		return
	}
	m.cacheFile = filepath.Join(stateDir, "worktrees.json")
	var projects []Project
	if data, err := os.ReadFile(m.cacheFile); err == nil && json.Unmarshal(data, &projects) == nil && !m.listed.Peek() {
		m.projects.Set(projects)
		m.listed.Set(true)
		m.stale.Set(true)
	}
}

func (m *Model) load(app *state.App, forced bool) {
	m.recall(app.StateDir)
	if app.Conn.Peek().Status != state.Open || (!forced && m.fresh()) {
		return
	}
	m.gen++
	gen := m.gen
	for _, network := range []bool{false, true} {
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
			defer cancel()
			var reply struct {
				Projects []Project `json:"projects"`
			}
			err := m.request(ctx, "worktrees.list", map[string]any{"network": network}, &reply)
			m.post(func() { m.apply(gen, network, reply.Projects, err) })
		}()
	}
}

func (m *Model) apply(gen int, network bool, projects []Project, err error) {
	if gen != m.gen || (!network && m.fullGen == gen) {
		return
	}
	m.stale.Set(false)
	if err != nil {
		m.loadErr.Set(kit.ErrorText(err))
		return
	}
	m.loadErr.Set("")
	m.projects.Set(projects)
	m.listed.Set(true)
	if !network {
		return
	}
	m.fullGen = gen
	m.listedAt = time.Now()
	saveList(m.cacheFile, projects)
	m.removing.Set(slices.DeleteFunc(slices.Clone(m.removing.Peek()), func(path string) bool {
		return !slices.ContainsFunc(projects, func(p Project) bool {
			return slices.ContainsFunc(p.Worktrees, func(r Row) bool { return r.Path == path })
		})
	}))
}

func (m *Model) requestDelete(row Row) {
	m.confirmGen++
	m.confirm.Set(confirmState{Row: row})
	m.confirmOn.Set(true)
}

func (m *Model) confirmDelete(app *state.App) {
	c := m.confirm.Peek()
	if c.Busy || !m.confirmOn.Peek() {
		return
	}
	c.Busy, c.Err = true, ""
	m.confirm.Set(c)
	path := c.Row.Path
	m.removing.Set(append(slices.Clone(m.removing.Peek()), path))
	gen := m.confirmGen
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
		defer cancel()
		var reply removeReply
		err := m.request(ctx, "worktrees.remove", map[string]any{"path": path, "force": c.Force}, &reply)
		m.post(func() {
			current := gen == m.confirmGen && m.confirmOn.Peek()
			if err != nil {
				m.removing.Set(slices.DeleteFunc(slices.Clone(m.removing.Peek()), func(p string) bool { return p == path }))
				if !current {
					return
				}
				var api *bridge.APIError
				c.Busy = false
				if !c.Force && errors.As(err, &api) && api.Code == "DIRTY_WORKTREE" {
					c.Force, c.Reason = true, kit.ErrorText(err)
				} else {
					c.Err = landflow.Fill("worktrees.delete.failed", "error", kit.ErrorText(err))
				}
				m.confirm.Set(c)
				return
			}
			if current {
				m.confirmOn.Set(false)
			}
			if reply.Residue != nil {
				m.toast(landflow.Fill("worktrees.delete.residue", "path", reply.Residue.Path, "reason", reply.Residue.Reason), "")
			}
			m.load(app, true)
		})
	}()
}
