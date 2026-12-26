package kanban

import (
	"context"
	"errors"
	"slices"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/state"
)

func testApp() *state.App {
	return &state.App{
		Tasks:    ui.NewSignalFunc([]bridge.TaskRow(nil), slices.Equal),
		Page:     ui.NewSignal("kanban"),
		Selected: ui.NewSignal(""),
	}
}

type testPost struct {
	mu sync.Mutex
	q  []func()
}

func (p *testPost) post(f func()) {
	p.mu.Lock()
	p.q = append(p.q, f)
	p.mu.Unlock()
}

func (p *testPost) drain() {
	for {
		p.mu.Lock()
		if len(p.q) == 0 {
			p.mu.Unlock()
			return
		}
		f := p.q[0]
		p.q = p.q[1:]
		p.mu.Unlock()
		f()
	}
}

func testBoardModel(app *state.App, boards []Board, request func(context.Context, string, any, any) error, post func(func())) *Model {
	m := &Model{
		app:           app,
		post:          post,
		request:       request,
		loading:       map[string]bool{},
		editing:       map[int]bool{},
		Boards:        ui.NewSignalFunc(boards, nil),
		BoardsLoaded:  ui.NewSignal(true),
		Stale:         ui.NewSignal(false),
		BoardsErr:     ui.NewSignal(""),
		ActiveRepo:    ui.NewSignal(boards[0].RepoRoot),
		Selected:      ui.NewSignal(0),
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
		Engines:       ui.NewSignalFunc([]EngineRow(nil), nil),
		Preferred:     ui.NewSignal(""),
	}
	return m
}

func waitFor(t *testing.T, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for !cond() && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	if !cond() {
		t.Fatal("condition not reached")
	}
}

func TestColumnsMappingAttentionAndCap(t *testing.T) {
	board := Board{RepoRoot: "/r", NextID: 50}
	for i := range 25 {
		board.Issues = append(board.Issues, Issue{ID: i + 1, Title: "d", Status: "done", Created: "2026-12-01"})
	}
	board.Issues = append(board.Issues,
		Issue{ID: 30, Title: "open", Status: "open", Created: "2026-12-02"},
		Issue{ID: 31, Title: "doing", Status: "doing", Created: "2026-12-02"},
		Issue{ID: 32, Title: "linked", Status: "open", TaskID: "t1", Created: "2026-12-03"},
		Issue{ID: 33, Title: "orphan", Status: "open", TaskID: "gone", Created: "2026-12-04"},
		Issue{ID: 34, Title: "hold", Status: "hold", Created: "2026-12-05"},
		Issue{ID: 35, Title: "waiting", Status: "doing", TaskID: "t2", Created: "2026-12-01"},
	)
	exists := map[string]bool{"t1": true, "t2": true}
	group := map[string]string{"t2": "waiting-on-you"}
	cols := ColumnsFor(board, group, exists)
	if len(cols) != 4 {
		t.Fatalf("columns = %d", len(cols))
	}
	if cols[0].Key != "backlog" || len(cols[0].Issues) != 2 {
		t.Fatalf("backlog = %+v", cols[0].Issues)
	}
	if cols[0].Issues[0].ID != 33 {
		t.Fatalf("backlog order = %+v", cols[0].Issues)
	}
	if cols[1].Key != "in_progress" || cols[1].Attention != 1 {
		t.Fatalf("in_progress = %+v", cols[1])
	}
	if cols[1].Issues[0].ID != 35 {
		t.Fatalf("attention first = %+v", cols[1].Issues)
	}
	if len(cols[2].Issues) != 1 || cols[2].Issues[0].ID != 34 {
		t.Fatalf("parked = %+v", cols[2].Issues)
	}
	if len(cols[3].Issues) != columnCap || cols[3].Hidden != 5 {
		t.Fatalf("done cap = %d hidden %d", len(cols[3].Issues), cols[3].Hidden)
	}
	if next := MoveSelection(cols, 0, "down"); next != cols[0].Issues[0].ID {
		t.Fatalf("first selection = %d", next)
	}
	if next := MoveSelection(cols, 33, "right"); next != cols[1].Issues[0].ID {
		t.Fatalf("right = %d", next)
	}
	if key := IssueColumnKey(board.Issues[25], exists); key != "backlog" {
		t.Fatalf("orphan linked column = %s", key)
	}
}

func TestDropIssueRollsBackAndDedupes(t *testing.T) {
	app := testApp()
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Repo: "/r"}})
	board := Board{RepoRoot: "/r", NextID: 5, Issues: []Issue{
		{ID: 1, Title: "one", Status: "open", Created: "2026-12-01"},
	}}
	release := make(chan struct{})
	started := make(chan struct{}, 1)
	var calls atomic.Int32
	var tp testPost
	m := testBoardModel(app, []Board{board}, func(ctx context.Context, op string, args any, out any) error {
		if op == "issue.setStatus" {
			calls.Add(1)
			started <- struct{}{}
			<-release
			return errors.New("boom")
		}
		return nil
	}, tp.post)
	m.Selected.Set(1)
	m.DropIssue(1, "parked")
	<-started
	m.DropIssue(1, "done")
	if calls.Load() != 1 {
		t.Fatalf("concurrent drop calls = %d, want 1", calls.Load())
	}
	cur, _ := m.ActiveBoard()
	if cur.Issues[0].Status != "hold" {
		t.Fatalf("optimistic status = %q, want hold", cur.Issues[0].Status)
	}
	close(release)
	waitFor(t, func() bool {
		tp.drain()
		m.mu.Lock()
		defer m.mu.Unlock()
		return !m.editing[1]
	})
	tp.drain()
	cur, _ = m.ActiveBoard()
	if cur.Issues[0].Status != "open" || cur.Issues[0].TaskID != "" {
		t.Fatalf("rollback = %+v", cur.Issues[0])
	}
}

func TestDropLinkedToBacklogUnlinks(t *testing.T) {
	app := testApp()
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Repo: "/r"}})
	board := Board{RepoRoot: "/r", NextID: 5, Issues: []Issue{
		{ID: 1, Title: "one", Status: "open", TaskID: "t1", Created: "2026-12-01"},
	}}
	done := make(chan string, 4)
	var tp testPost
	m := testBoardModel(app, []Board{board}, func(ctx context.Context, op string, args any, out any) error {
		done <- op
		if op == "issue.list" {
			if b, ok := out.(*Board); ok {
				*b = Board{RepoRoot: "/r", NextID: 5, Issues: []Issue{{ID: 1, Title: "one", Status: "open", Created: "2026-12-01"}}}
			}
		}
		return nil
	}, tp.post)
	m.Selected.Set(1)
	m.DropIssue(1, "backlog")
	first := <-done
	if first != "issue.update" {
		t.Fatalf("first op = %s, want issue.update", first)
	}
	waitFor(t, func() bool {
		tp.drain()
		m.mu.Lock()
		busy := m.loading["boards"] || m.editing[1]
		m.mu.Unlock()
		return !busy
	})
	tp.drain()
}

func TestDrawerCreateDedupesAndKeepsFieldsOnError(t *testing.T) {
	app := testApp()
	board := Board{RepoRoot: "/r", NextID: 7, Issues: []Issue{}}
	release := make(chan struct{})
	started := make(chan struct{}, 1)
	var calls atomic.Int32
	var tp testPost
	m := testBoardModel(app, []Board{board}, func(ctx context.Context, op string, args any, out any) error {
		if op == "issue.create" {
			calls.Add(1)
			started <- struct{}{}
			<-release
			return errors.New("bad")
		}
		return nil
	}, tp.post)
	m.OpenCreate()
	m.FormTitle.Set("Fix login")
	m.FormBody.Set("Details stay")
	m.CommitDrawer()
	<-started
	m.CommitDrawer()
	if calls.Load() != 1 {
		t.Fatalf("create calls = %d, want 1", calls.Load())
	}
	close(release)
	waitFor(t, func() bool {
		m.mu.Lock()
		busy := m.loading["drawer"]
		m.mu.Unlock()
		return !busy
	})
	tp.drain()
	if !m.DrawerOpen.Peek() || m.FormTitle.Peek() != "Fix login" || m.FormBody.Peek() != "Details stay" {
		t.Fatalf("draft lost: open=%v title=%q body=%q", m.DrawerOpen.Peek(), m.FormTitle.Peek(), m.FormBody.Peek())
	}
	if m.DrawerErr.Peek() == "" {
		t.Fatal("expected visible error")
	}
}

func TestIssuesStartDedupesAndOpensTask(t *testing.T) {
	app := testApp()
	app.Page.Set("issues")
	release := make(chan struct{})
	started := make(chan struct{}, 1)
	var calls atomic.Int32
	var qmu sync.Mutex
	var queue []func()
	post := func(f func()) {
		qmu.Lock()
		queue = append(queue, f)
		qmu.Unlock()
	}
	drain := func() {
		for {
			qmu.Lock()
			if len(queue) == 0 {
				qmu.Unlock()
				return
			}
			f := queue[0]
			queue = queue[1:]
			qmu.Unlock()
			f()
		}
	}
	m := &IssuesModel{
		app:           app,
		post:          post,
		loading:       map[string]bool{},
		Source:        ui.NewSignal("issues"),
		Repos:         ui.NewSignalFunc([]string{"/r"}, nil),
		Repo:          ui.NewSignal("/r"),
		Mine:          ui.NewSignal(false),
		Cursor:        ui.NewSignal(0),
		Items:         ui.NewSignalFunc([]WorkItem{{Number: 3, Title: "bug"}}, nil),
		Links:         ui.NewSignalFunc(map[int]string{}, nil),
		Loaded:        ui.NewSignal(true),
		Err:           ui.NewSignal(""),
		Stale:         ui.NewSignal(false),
		Starting:      ui.NewSignal(false),
		Notice:        ui.NewSignal(""),
		Reviews:       ui.NewSignal[*ReviewReply](nil),
		ReviewsLoaded: ui.NewSignal(false),
		ReviewsErr:    ui.NewSignal(""),
		ReviewsStale:  ui.NewSignal(false),
		ReviewBusy:    ui.NewSignal(0),
		ReviewNotice:  ui.NewSignal(""),
		request: func(ctx context.Context, op string, args any, out any) error {
			if op == "workitem.start" {
				calls.Add(1)
				started <- struct{}{}
				<-release
				res := out.(*WorkItemStart)
				res.Started = true
				res.TaskID = "new-task"
			}
			return nil
		},
	}
	m.StartWork(WorkItem{Number: 3, Title: "bug"})
	<-started
	m.StartWork(WorkItem{Number: 3, Title: "bug"})
	if calls.Load() != 1 {
		t.Fatalf("workitem.start calls = %d, want 1", calls.Load())
	}
	close(release)
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		drain()
		m.mu.Lock()
		busy := len(m.loading) > 0
		m.mu.Unlock()
		if app.Selected.Peek() == "new-task" && !busy {
			break
		}
		time.Sleep(time.Millisecond)
	}
	drain()
	if app.Selected.Peek() != "new-task" {
		t.Fatal("new task was not opened")
	}
	if app.Page.Peek() != "" {
		t.Fatalf("page should close on jump, got %q", app.Page.Peek())
	}
}

func TestIssuesReviewErrorHints(t *testing.T) {
	if reviewErrorHint("missing") != "没有安装 `gh` 命令行，或不在 PATH 中。" && reviewErrorHint("missing") != "The `gh` CLI is not installed or not on PATH." {
		t.Fatalf("missing hint = %q", reviewErrorHint("missing"))
	}
	if reviewErrorHint("gh-missing") != reviewErrorHint("missing") {
		t.Fatalf("prefixed missing hint = %q", reviewErrorHint("gh-missing"))
	}
}
