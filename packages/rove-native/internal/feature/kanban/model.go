package kanban

import (
	"context"
	"encoding/json"
	"errors"
	"maps"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

const (
	columnCap = 20
	pollEvery = 5 * time.Second
)

type Issue struct {
	ID      int    `json:"id"`
	Title   string `json:"title"`
	Status  string `json:"status"`
	Created string `json:"created"`
	Body    string `json:"body"`
	TaskID  string `json:"taskId,omitempty"`
}

type Board struct {
	RepoRoot  string  `json:"repoRoot"`
	Exists    bool    `json:"exists"`
	NextID    int     `json:"nextId"`
	Issues    []Issue `json:"issues"`
	Skipped   int     `json:"skipped"`
	ReadError string  `json:"-"`
}

type Column struct {
	Key       string
	Issues    []Issue
	Hidden    int
	Attention int
}

type EventRow struct {
	Kind string  `json:"kind"`
	At   float64 `json:"at"`
	Tail string  `json:"tail"`
}

type EngineRow struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type EngineList struct {
	Engines   []EngineRow `json:"engines"`
	Preferred string      `json:"preferred"`
}

type ReposReply struct {
	Repos []string `json:"repos"`
}

type BuiltinMod struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Installed bool   `json:"installed"`
}

type BuiltinModsReply struct {
	Mods []BuiltinMod `json:"mods"`
}

type DragCard struct {
	ID int
}

type Model struct {
	app     *state.App
	ctx     *ui.Context
	mu      sync.Mutex
	request func(context.Context, string, any, any) error
	post    func(func())
	loading map[string]bool
	pollGen int
	editing map[int]bool
	lastErr string

	ModsKnown *ui.Signal[bool]
	ModsOn    *ui.Signal[bool]

	Boards       *ui.Signal[[]Board]
	BoardsLoaded *ui.Signal[bool]
	Stale        *ui.Signal[bool]
	BoardsErr    *ui.Signal[string]

	ActiveRepo *ui.Signal[string]
	Selected   *ui.Signal[int]

	Engines   *ui.Signal[[]EngineRow]
	Preferred *ui.Signal[string]

	DrawerOpen    *ui.Signal[bool]
	DrawerCreate  *ui.Signal[bool]
	DrawerIssue   *ui.Signal[*Issue]
	DrawerErr     *ui.Signal[string]
	DrawerBusy    *ui.Signal[bool]
	FormTitle     *ui.Signal[string]
	FormBody      *ui.Signal[string]
	FormStatus    *ui.Signal[string]
	FormEngine    *ui.Signal[string]
	FormPlacement *ui.Signal[string]
	FormJump      *ui.Signal[bool]

	Events       *ui.Signal[[]EventRow]
	EventsFor    *ui.Signal[string]
	EventsLoaded *ui.Signal[bool]
	EventsErr    *ui.Signal[string]

	DeleteOpen  *ui.Signal[bool]
	DeleteIssue *ui.Signal[*Issue]
}

var (
	modelsMu sync.Mutex
	models   = map[*state.App]*Model{}
)

func Register(r *feature.Registry) {
	r.AddPage(feature.Page{ID: "kanban", Title: func() string { return i18n.Peek("kanban.title") }, Icon: "layout-kanban", View: View})
	RegisterIssues(r)
}

func modelFor(app *state.App) *Model {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	m := models[app]
	if m == nil {
		m = newModel(app)
		models[app] = m
	}
	return m
}

func newModel(app *state.App) *Model {
	m := &Model{
		app:           app,
		request:       app.Client.Request,
		post:          app.Post,
		loading:       map[string]bool{},
		editing:       map[int]bool{},
		ModsKnown:     ui.NewSignal(false),
		ModsOn:        ui.NewSignal(true),
		Boards:        ui.NewSignalFunc([]Board(nil), nil),
		BoardsLoaded:  ui.NewSignal(false),
		Stale:         ui.NewSignal(false),
		BoardsErr:     ui.NewSignal(""),
		ActiveRepo:    ui.NewSignal(""),
		Selected:      ui.NewSignal(0),
		Engines:       ui.NewSignalFunc([]EngineRow(nil), nil),
		Preferred:     ui.NewSignal(""),
		DrawerOpen:    ui.NewSignal(false),
		DrawerCreate:  ui.NewSignal(false),
		DrawerIssue:   ui.NewSignal[*Issue](nil),
		DrawerErr:     ui.NewSignal(""),
		DrawerBusy:    ui.NewSignal(false),
		FormTitle:     ui.NewSignal(""),
		FormBody:      ui.NewSignal(""),
		FormStatus:    ui.NewSignal("open"),
		FormEngine:    ui.NewSignal(""),
		FormPlacement: ui.NewSignal("worktree"),
		FormJump:      ui.NewSignal(false),
		Events:        ui.NewSignalFunc([]EventRow(nil), nil),
		EventsFor:     ui.NewSignal(""),
		EventsLoaded:  ui.NewSignal(false),
		EventsErr:     ui.NewSignal(""),
		DeleteOpen:    ui.NewSignal(false),
		DeleteIssue:   ui.NewSignal[*Issue](nil),
	}
	app.Client.OnOpen(func() {
		go func() {
			if app.Page.Peek() == "kanban" {
				m.Enter()
			}
		}()
	})
	return m
}

func (m *Model) Enter() {
	m.loadMods()
	m.loadEngines()
	m.loadBoards()
	m.StartPoll()
}

func (m *Model) StartPoll() {
	m.mu.Lock()
	m.pollGen++
	gen := m.pollGen
	m.mu.Unlock()
	go func() {
		tick := time.NewTicker(pollEvery)
		defer tick.Stop()
		for range tick.C {
			if m.app.Page.Peek() != "kanban" {
				return
			}
			m.mu.Lock()
			same := m.pollGen == gen
			m.mu.Unlock()
			if !same {
				return
			}
			m.loadBoards()
		}
	}()
}

func errorText(err error) string {
	if err == nil {
		return ""
	}
	var apiErr *bridge.APIError
	if errors.As(err, &apiErr) {
		if apiErr.Message != "" {
			if apiErr.Code != "" {
				return apiErr.Code + ": " + apiErr.Message
			}
			return apiErr.Message
		}
		if apiErr.Code != "" {
			return apiErr.Code
		}
	}
	return err.Error()
}

func (m *Model) do(ctx context.Context, op string, args any, out any) error {
	if m.request != nil {
		return m.request(ctx, op, args, out)
	}
	return m.app.Client.Request(ctx, op, args, out)
}

func (m *Model) begin(key string) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.loading[key] {
		return false
	}
	m.loading[key] = true
	return true
}

func (m *Model) end(key string) {
	m.mu.Lock()
	delete(m.loading, key)
	m.mu.Unlock()
}

func (m *Model) claimIssue(id int) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.editing[id] {
		return false
	}
	m.editing[id] = true
	return true
}

func (m *Model) releaseIssue(id int) {
	m.mu.Lock()
	delete(m.editing, id)
	m.mu.Unlock()
}

func (m *Model) loadMods() {
	if !m.begin("mods") {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply BuiltinModsReply
		err := m.do(ctx, "builtinMods.list", map[string]any{}, &reply)
		m.end("mods")
		if err != nil {
			return
		}
		on := true
		for _, mod := range reply.Mods {
			if mod.ID == "kanban" {
				on = mod.Installed
				break
			}
		}
		m.post(func() {
			m.ModsOn.Set(on)
			m.ModsKnown.Set(true)
		})
	}()
}

func (m *Model) loadEngines() {
	if !m.begin("engines") {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply EngineList
		err := m.do(ctx, "engines.list", map[string]any{"all": true}, &reply)
		m.end("engines")
		if err != nil {
			return
		}
		m.post(func() {
			m.Engines.Set(reply.Engines)
			m.Preferred.Set(reply.Preferred)
			if m.FormEngine.Peek() == "" {
				if reply.Preferred != "" {
					m.FormEngine.Set(reply.Preferred)
				} else if len(reply.Engines) > 0 {
					m.FormEngine.Set(reply.Engines[0].ID)
				}
			}
		})
	}()
}

func (m *Model) loadBoards() {
	if !m.begin("boards") {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
		defer cancel()
		var saved, stored ReposReply
		_ = m.do(ctx, "repos.list", map[string]any{}, &saved)
		_ = m.do(ctx, "issue.repos", map[string]any{}, &stored)
		repos := gatherRepos(m.app.Tasks.Peek(), saved.Repos, stored.Repos)
		boards := make([]Board, len(repos))
		type result struct {
			idx   int
			board Board
			err   error
		}
		results := make(chan result, len(repos))
		for i, repo := range repos {
			go func(idx int, repo string) {
				cctx, ccancel := context.WithTimeout(context.Background(), 20*time.Second)
				defer ccancel()
				var board Board
				err := m.do(cctx, "issue.list", map[string]any{"repo": repo}, &board)
				if err == nil && board.RepoRoot == "" {
					board.RepoRoot = repo
				}
				results <- result{idx: idx, board: board, err: err}
			}(i, repo)
		}
		for range repos {
			r := <-results
			if r.err != nil {
				boards[r.idx] = Board{RepoRoot: repos[r.idx], NextID: 1, ReadError: errorText(r.err)}
			} else {
				boards[r.idx] = r.board
			}
		}
		sort.SliceStable(boards, func(i, j int) bool { return boards[i].RepoRoot < boards[j].RepoRoot })
		m.end("boards")
		m.post(func() {
			active := m.ActiveRepo.Peek()
			if active == "" && len(boards) > 0 {
				chosen := ""
				for _, t := range m.app.Tasks.Peek() {
					id := m.app.Selected.Peek()
					if t.ID == id && t.Repo != "" {
						chosen = t.Repo
						break
					}
				}
				found := chosen != ""
				for _, b := range boards {
					if b.RepoRoot == chosen {
						found = true
					}
				}
				if !found && len(boards) > 0 {
					chosen = boards[0].RepoRoot
				}
				active = chosen
				m.ActiveRepo.Set(active)
			}
			m.Boards.Set(boards)
			m.BoardsLoaded.Set(true)
			m.Stale.Set(false)
			m.BoardsErr.Set("")
			key := ""
			for _, b := range boards {
				if b.ReadError != "" {
					key += b.RepoRoot + "\x00" + b.ReadError + "\n"
				}
			}
			if key != "" && key != m.lastErr {
				for _, b := range boards {
					if b.ReadError != "" {
						m.toast("error", fill("kanban.readFailedToast", "repo", baseName(b.RepoRoot), "error", b.ReadError))
					}
				}
			}
			m.lastErr = key
			m.ensureSelection()
		})
	}()
}

func gatherRepos(tasks []bridge.TaskRow, saved, stored []string) []string {
	seen := map[string]bool{}
	var out []string
	add := func(repo string) {
		repo = strings.TrimSpace(repo)
		if repo == "" || seen[repo] {
			return
		}
		seen[repo] = true
		out = append(out, repo)
	}
	for _, t := range tasks {
		add(t.Repo)
	}
	for _, r := range saved {
		add(r)
	}
	for _, r := range stored {
		add(r)
	}
	sort.Strings(out)
	return out
}

func baseName(path string) string {
	trimmed := strings.TrimRight(path, "/")
	if i := strings.LastIndex(trimmed, "/"); i >= 0 && i+1 < len(trimmed) {
		return trimmed[i+1:]
	}
	if trimmed == "" {
		return path
	}
	return trimmed
}

func (m *Model) ActiveBoard() (*Board, int) {
	boards := m.Boards.Peek()
	repo := m.ActiveRepo.Peek()
	for i := range boards {
		if boards[i].RepoRoot == repo {
			return &boards[i], i
		}
	}
	if len(boards) > 0 {
		return &boards[0], 0
	}
	return nil, -1
}

func (m *Model) ReplaceBoard(idx int, b Board) {
	m.Boards.Update(func(old []Board) []Board {
		next := append([]Board(nil), old...)
		if idx >= 0 && idx < len(next) {
			next[idx] = b
		}
		return next
	})
}

func (m *Model) SetActiveRepo(repo string) {
	m.ActiveRepo.Set(repo)
	m.Selected.Set(0)
}

func (m *Model) ensureSelection() {
	board, _ := m.ActiveBoard()
	if board == nil {
		if m.Selected.Peek() != 0 {
			m.Selected.Set(0)
		}
		return
	}
	cols := ColumnsFor(*board, m.TaskGroupMap(), m.TaskExistsMap())
	id := m.Selected.Peek()
	for _, c := range cols {
		for _, issue := range c.Issues {
			if issue.ID == id {
				return
			}
		}
	}
	if len(cols) > 0 && len(cols[0].Issues) > 0 {
		m.Selected.Set(cols[0].Issues[0].ID)
	} else if id != 0 {
		m.Selected.Set(0)
	}
}

func (m *Model) TaskGroupMap() map[string]string {
	out := map[string]string{}
	for _, t := range m.app.Tasks.Peek() {
		if t.Group != "" {
			out[t.ID] = t.Group
		}
	}
	return out
}

func (m *Model) TaskExistsMap() map[string]bool {
	out := map[string]bool{}
	for _, t := range m.app.Tasks.Peek() {
		out[t.ID] = true
	}
	return out
}

func IssueColumnKey(issue Issue, taskExists map[string]bool) string {
	switch issue.Status {
	case "done":
		return "done"
	case "hold":
		return "parked"
	}
	if issue.TaskID != "" && taskExists[issue.TaskID] {
		return "in_progress"
	}
	if issue.Status == "doing" {
		return "in_progress"
	}
	return "backlog"
}

func compareIssues(a, b Issue) bool {
	if a.Created != b.Created {
		return a.Created > b.Created
	}
	return a.ID > b.ID
}

func ColumnsFor(board Board, taskGroup map[string]string, taskExists map[string]bool) []Column {
	buckets := map[string][]Issue{"backlog": {}, "in_progress": {}, "parked": {}, "done": {}}
	for _, issue := range board.Issues {
		key := IssueColumnKey(issue, taskExists)
		buckets[key] = append(buckets[key], issue)
	}
	order := []string{"backlog", "in_progress", "parked", "done"}
	cols := make([]Column, 0, len(order))
	for _, key := range order {
		list := buckets[key]
		sort.SliceStable(list, func(i, j int) bool { return compareIssues(list[i], list[j]) })
		col := Column{Key: key}
		if key == "in_progress" {
			var attention, rest []Issue
			for _, issue := range list {
				if issue.TaskID != "" && taskGroup[issue.TaskID] == "waiting-on-you" {
					attention = append(attention, issue)
				} else {
					rest = append(rest, issue)
				}
			}
			col.Attention = len(attention)
			list = append(attention, rest...)
		}
		if (key == "done" || key == "parked") && len(list) > columnCap {
			col.Hidden = len(list) - columnCap
			list = list[:columnCap]
		}
		col.Issues = list
		cols = append(cols, col)
	}
	return cols
}

func MoveSelection(cols []Column, current int, dir string) int {
	first := 0
	for _, c := range cols {
		if len(c.Issues) > 0 {
			first = c.Issues[0].ID
			break
		}
	}
	if current == 0 {
		return first
	}
	col, row := -1, -1
	for ci, c := range cols {
		for ri, issue := range c.Issues {
			if issue.ID == current {
				col, row = ci, ri
				break
			}
		}
		if col >= 0 {
			break
		}
	}
	if col < 0 {
		return first
	}
	if dir == "up" || dir == "down" {
		list := cols[col].Issues
		next := row - 1
		if dir == "down" {
			next = row + 1
		}
		if next < 0 {
			next = 0
		}
		if next >= len(list) {
			next = len(list) - 1
		}
		if next >= 0 && next < len(list) {
			return list[next].ID
		}
		return current
	}
	step := 1
	if dir == "left" {
		step = -1
	}
	for c := col + step; c >= 0 && c < len(cols); c += step {
		list := cols[c].Issues
		if len(list) == 0 {
			continue
		}
		idx := row
		if idx >= len(list) {
			idx = len(list) - 1
		}
		return list[idx].ID
	}
	return current
}

func (m *Model) StatusForColumn(key string) string {
	switch key {
	case "in_progress":
		return "doing"
	case "parked":
		return "hold"
	case "done":
		return "done"
	}
	return "open"
}

func (m *Model) toast(kind, text string) {
	if m.ctx != nil {
		m.ctx.AddToast(ui.Toast{Type: kind, Title: text, Timeout: 6 * time.Second})
	}
}

func fill(key string, kv ...string) string {
	s := i18n.Peek(key)
	for i := 0; i+1 < len(kv); i += 2 {
		s = strings.ReplaceAll(s, "{"+kv[i]+"}", kv[i+1])
	}
	return s
}

func fillT(key string, kv ...string) string {
	s := i18n.T(key)
	for i := 0; i+1 < len(kv); i += 2 {
		s = strings.ReplaceAll(s, "{"+kv[i]+"}", kv[i+1])
	}
	return s
}

func i18nP(key string) string { return i18n.Peek(key) }
func i18nT(key string) string { return i18n.T(key) }

func cloneIssues(list []Issue) []Issue {
	return append([]Issue(nil), list...)
}

func cloneBoard(b Board) Board {
	next := b
	next.Issues = cloneIssues(b.Issues)
	return next
}

func cloneBoards(list []Board) []Board {
	out := make([]Board, len(list))
	for i, b := range list {
		out[i] = cloneBoard(b)
	}
	return out
}

func mapCopy(m map[string]bool) map[string]bool { return maps.Clone(m) }

func (m *Model) taskLabel(id string) (string, bool) {
	for _, t := range m.app.Tasks.Peek() {
		if t.ID == id {
			return t.Label, true
		}
	}
	return "", false
}

func (m *Model) OpenTask(id string) {
	m.app.Page.Set("")
	m.app.Selected.Set(id)
}

func today() string { return time.Now().Format("2006-01-02") }

var _ = json.Valid
