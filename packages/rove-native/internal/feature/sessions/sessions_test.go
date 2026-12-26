package sessions

import (
	"encoding/json"
	"fmt"
	"maps"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/gorilla/websocket"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func task(id, repo, created string) bridge.TaskRow {
	return bridge.TaskRow{
		ID:        id,
		Label:     "Task " + id,
		Title:     "Task " + id,
		Repo:      repo,
		CreatedAt: created,
	}
}

func TestGroupLabelOpensProjectAndToggleFolds(t *testing.T) {
	i18n.Set("zh")
	t.Setenv("ROVE_NATIVE_UI_STATE", filepath.Join(t.TempDir(), "layout.json"))
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	app.Tasks.Set([]bridge.TaskRow{
		task("t1", "/work/alpha", "2026-01-02T00:00:00Z"),
		task("t2", "/work/alpha", "2026-01-03T00:00:00Z"),
	})
	app.Selected.Set("t1")
	reg := &feature.Registry{}
	Register(reg)
	tt := ui.NewTester(func() { View(app, reg) }, 320, 600)
	if err := tt.Click("alpha"); err != nil {
		t.Fatal(err)
	}
	if app.Page.Peek() != "sessions" || projectOf(app) != "/work/alpha" {
		t.Fatalf("project click = page %q repo %q", app.Page.Peek(), projectOf(app))
	}
	app.Page.Set("")
	tt.Frame()
	if err := tt.Click("折叠分组"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if app.Page.Peek() == "sessions" {
		t.Fatal("fold toggle opened the project page")
	}
	if tt.HasText("Task t1") || tt.HasText("Task t2") {
		t.Fatalf("fold toggle did not collapse the group: %q", tt.Texts())
	}
}

func TestEngineBadgeFallsBackToInitialWhileIconsLoad(t *testing.T) {
	i18n.Set("zh")
	t.Setenv("ROVE_NATIVE_UI_STATE", filepath.Join(t.TempDir(), "layout.json"))
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	row := task("t1", "/work/alpha", "2026-01-02T00:00:00Z")
	row.Engine = &bridge.Engine{ID: "zeta", Name: "Zeta"}
	app.Tasks.Set([]bridge.TaskRow{row})
	app.Selected.Set("t1")
	tt := ui.NewTester(func() { View(app, nil) }, 320, 600)
	if !tt.HasText("Z") {
		t.Fatalf("engine icon fallback missing before engines.list: %q", tt.Texts())
	}
}

func TestBuildGroupsByProjectAndSorts(t *testing.T) {
	i18n.Set("zh")
	tasks := []bridge.TaskRow{
		task("t1", "/work/alpha", "2026-01-02T00:00:00Z"),
		task("t2", "/work/alpha", "2026-01-03T00:00:00Z"),
		task("t3", "/work/beta", "2026-01-04T00:00:00Z"),
		task("t4", "", "2026-01-01T00:00:00Z"),
		task("t5", "/work/gamma", "2026-01-05T00:00:00Z"),
		task("t6", "/work/delta", "2026-01-06T00:00:00Z"),
	}
	tasks[3].NoProject = true
	tasks[4].Routine = true
	tasks[5].Archived = true

	items := Build(tasks, nil, nil)
	want := []struct {
		kind  string
		key   string
		label string
		id    string
	}{
		{KindGroup, "g:~ungrouped", "未分组", ""},
		{KindTask, "t:t4", "", "t4"},
		{KindGroup, "g:/work/beta", "beta", ""},
		{KindTask, "t:t3", "", "t3"},
		{KindGroup, "g:/work/alpha", "alpha", ""},
		{KindTask, "t:t2", "", "t2"},
		{KindTask, "t:t1", "", "t1"},
	}
	if len(items) != len(want) {
		t.Fatalf("items = %d, want %d: %+v", len(items), len(want), items)
	}
	for i, w := range want {
		got := items[i]
		if got.Kind != w.kind || got.Key != w.key || got.Label != w.label || got.ID != w.id {
			t.Errorf("item %d = %s %q %q %q, want %s %q %q %q", i, got.Kind, got.Key, got.Label, got.ID, w.kind, w.key, w.label, w.id)
		}
	}

	collapsed := Build(tasks, nil, map[string]bool{"~ungrouped": true, "/work/alpha": true})
	var keys []string
	for _, it := range collapsed {
		keys = append(keys, it.Key)
	}
	if fmt.Sprint(keys) != "[g:~ungrouped g:/work/beta t:t3 g:/work/alpha]" {
		t.Fatalf("collapsed items = %v", keys)
	}
}

func TestLookOf(t *testing.T) {
	cases := []struct {
		row  bridge.TaskRow
		want Look
	}{
		{bridge.TaskRow{RowStatus: &bridge.RowStatus{Kind: "running"}}, LookWorking},
		{bridge.TaskRow{RowStatus: &bridge.RowStatus{Kind: "needs-input"}}, LookWaiting},
		{bridge.TaskRow{RowStatus: &bridge.RowStatus{Kind: "attention", Reason: "error"}}, LookError},
		{bridge.TaskRow{RowStatus: &bridge.RowStatus{Kind: "attention", Reason: "rate_limited", AutoResumes: true}}, LookPaused},
		{bridge.TaskRow{RowStatus: &bridge.RowStatus{Kind: "unseen"}}, LookDone},
		{bridge.TaskRow{RowStatus: &bridge.RowStatus{Kind: "idle"}}, LookIdle},
		{bridge.TaskRow{Group: "waiting-on-you"}, LookWaiting},
		{bridge.TaskRow{Group: "working"}, LookWorking},
		{bridge.TaskRow{Group: "ready-for-review"}, LookDone},
	}
	for i, c := range cases {
		if got := LookOf(c.row); got != c.want {
			t.Errorf("case %d: look = %s, want %s", i, got, c.want)
		}
	}
}

func TestSidebarVirtualizesClicksAndCollapses(t *testing.T) {
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	repos := []string{"alpha", "beta", "gamma"}
	const total = 1500
	base := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	tasks := make([]bridge.TaskRow, 0, total)
	for i := range total {
		tasks = append(tasks, bridge.TaskRow{
			ID:        fmt.Sprintf("t%d", i),
			Label:     fmt.Sprintf("Task %d", i),
			Title:     fmt.Sprintf("Task %d", i),
			Repo:      "/work/" + repos[i%len(repos)],
			CreatedAt: base.Add(time.Duration(i) * time.Minute).Format(time.RFC3339),
		})
	}
	app.Tasks.Set(tasks)

	tt := ui.NewTester(func() { View(app, nil) }, 300, 600)
	if made := tt.Stats().Made; made > 400 {
		t.Errorf("first frame made %d nodes for %d sessions, want virtualized", made, total)
	}
	if !tt.HasText("Task 1499") {
		t.Fatalf("latest session not visible: %q", tt.Texts())
	}
	if err := tt.Click("Task 1499"); err != nil {
		t.Fatal(err)
	}
	if app.Selected.Peek() != "t1499" {
		t.Fatalf("selected = %q, want t1499", app.Selected.Peek())
	}

	if err := tt.Click("gamma"); err != nil {
		t.Fatal(err)
	}
	if tt.HasText("Task 1499") {
		t.Fatalf("collapsed group still shows its rows: %q", tt.Texts())
	}
	if !tt.HasText("Task 1498") {
		t.Fatalf("next group not shown after collapse: %q", tt.Texts())
	}
	if err := tt.Click("gamma"); err != nil {
		t.Fatal(err)
	}
	if !tt.HasText("Task 1499") {
		t.Fatalf("expanded group shows no rows: %q", tt.Texts())
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Errorf("untracked reads: %v", u)
	}
	if w := tt.OwnedWrites(); len(w) > 0 {
		t.Errorf("writes in view or effect: %v", w)
	}
}

func TestChildOrderStaysFixed(t *testing.T) {
	i18n.Set("zh")
	base := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	at := func(h int) string { return base.Add(time.Duration(h) * time.Hour).Format(time.RFC3339) }
	parent := bridge.TaskRow{ID: "p", Label: "Parent", Repo: "/work/alpha", CreatedAt: at(0), UpdatedAt: at(0)}
	c1 := bridge.TaskRow{ID: "c1", Label: "One", Repo: "/work/alpha", CreatedAt: at(5), UpdatedAt: at(5)}
	c2 := bridge.TaskRow{ID: "c2", Label: "Two", Repo: "/work/alpha", CreatedAt: at(6), UpdatedAt: at(6)}
	c3 := bridge.TaskRow{ID: "c3", Label: "Three", Repo: "/work/alpha", CreatedAt: at(7), UpdatedAt: at(7)}
	topA := bridge.TaskRow{ID: "a", Label: "A", Repo: "/work/gamma", CreatedAt: at(2), UpdatedAt: at(2)}
	topB := bridge.TaskRow{ID: "b", Label: "B", Repo: "/work/gamma", CreatedAt: at(1), UpdatedAt: at(1)}
	meta := map[string]Meta{
		"c1": {Parent: "p"},
		"c2": {Parent: "p"},
		"c3": {Parent: "p"},
	}
	tasks := []bridge.TaskRow{c3, c2, c1, parent, topA, topB}

	ids := func(items []Item) []string {
		var out []string
		for _, it := range items {
			if it.Kind == KindTask {
				out = append(out, it.ID)
			}
		}
		return out
	}
	got := ids(Build(tasks, meta, nil))
	want := "[p c3 c2 c1 a b]"
	if fmt.Sprint(got) != want {
		t.Fatalf("tasks = %v, want %s", got, want)
	}

	tasks[0].UpdatedAt = at(900)
	tasks[0].RowStatus = &bridge.RowStatus{Kind: "running"}
	meta["c3"] = Meta{Parent: "p", ActivitySince: base.Add(1000 * time.Hour).UnixMilli()}
	got = ids(Build(tasks, meta, nil))
	if fmt.Sprint(got) != want {
		t.Fatalf("child order moved with activity/status: %v", got)
	}

	tasks[5].UpdatedAt = at(500)
	got = ids(Build(tasks, meta, nil))
	want = "[p c3 c2 c1 a b]"
	if fmt.Sprint(got) != want {
		t.Fatalf("recent top-level order moved with update time: %v, want %s", got, want)
	}

	older := ids(build(tasks, meta, nil, SortActivity, GroupProject))
	if wantOlder := "[p c1 c2 c3 b a]"; fmt.Sprint(older) != wantOlder {
		t.Fatalf("activity children = %v, want %s", older, wantOlder)
	}
	attention := ids(build(tasks, meta, nil, SortAttention, GroupProject))
	if wantAttention := "[b a p c1 c2 c3]"; fmt.Sprint(attention) != wantAttention {
		t.Fatalf("attention children = %v, want %s", attention, wantAttention)
	}
}

func TestFoldChildrenAndDepthCap(t *testing.T) {
	i18n.Set("zh")
	at := func(h int) string {
		return time.Date(2026, 1, 1, h, 0, 0, 0, time.UTC).Format(time.RFC3339)
	}
	tasks := []bridge.TaskRow{
		{ID: "p", Label: "P", Repo: "/r/a", CreatedAt: at(0)},
		{ID: "c1", Label: "C1", Repo: "/r/a", CreatedAt: at(1)},
		{ID: "c2", Label: "C2", Repo: "/r/a", CreatedAt: at(2)},
		{ID: "g1", Label: "G1", Repo: "/r/a", CreatedAt: at(3)},
		{ID: "g2", Label: "G2", Repo: "/r/a", CreatedAt: at(4)},
	}
	meta := map[string]Meta{
		"c1": {Parent: "p"},
		"c2": {Parent: "p"},
		"g1": {Parent: "c2"},
		"g2": {Parent: "g1"},
	}
	items := Build(tasks, meta, nil)
	var seen []Item
	for _, it := range items {
		if it.Kind == KindTask {
			seen = append(seen, it)
		}
	}
	if len(seen) != 5 {
		t.Fatalf("task rows = %d, want 5", len(seen))
	}
	if seen[0].ChildCount != 4 || seen[0].Depth != 1 {
		t.Fatalf("parent = %+v", seen[0])
	}
	wantDepth := []int{1, 2, 3, 3, 2}
	wantLevel := []int{1, 2, 3, 4, 2}
	for i, it := range seen {
		if it.Depth != wantDepth[i] || it.Level != wantLevel[i] {
			t.Errorf("row %s depth/level = %d/%d, want %d/%d", it.ID, it.Depth, it.Level, wantDepth[i], wantLevel[i])
		}
	}
	folded := Build(tasks, meta, map[string]bool{FoldKey("p"): true})
	var ids []string
	for _, it := range folded {
		if it.Kind == KindTask {
			ids = append(ids, it.ID)
			if it.ID == "p" && !it.Collapsed {
				t.Error("p not marked collapsed")
			}
		}
	}
	if fmt.Sprint(ids) != "[p]" {
		t.Fatalf("folded rows = %v, want [p]", ids)
	}
	nested := Build(tasks, meta, map[string]bool{FoldKey("c2"): true})
	ids = nil
	for _, it := range nested {
		if it.Kind == KindTask {
			ids = append(ids, it.ID)
		}
	}
	if fmt.Sprint(ids) != "[p c2 c1]" {
		t.Fatalf("folded child rows = %v", ids)
	}
}

func TestRowMenuFoldAndRenameFailureKeepsText(t *testing.T) {
	i18n.Set("zh")
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	at := "2026-01-01T00:00:00Z"
	app.Tasks.Set([]bridge.TaskRow{
		{ID: "p", Label: "Parent", Title: "Parent", Repo: "/r/a", CreatedAt: at},
		{ID: "c1", Label: "Child", Title: "Child", Repo: "/r/a", ParentTaskID: "p", CreatedAt: "2026-01-01T01:00:00Z"},
	})

	tt := ui.NewTester(func() { View(app, nil) }, 320, 600)
	if !tt.HasText("Child") {
		t.Fatalf("child missing: %q", tt.Texts())
	}
	if err := tt.Click("折叠子会话"); err != nil {
		t.Fatal(err)
	}
	if app.Selected.Peek() != "" {
		t.Errorf("fold toggle selected the row: %q", app.Selected.Peek())
	}
	if tt.HasText("Child") {
		t.Fatal("child still shown after fold")
	}
	if err := tt.Click("展开子会话"); err != nil {
		t.Fatal(err)
	}
	if !tt.HasText("Child") {
		t.Fatal("child did not come back")
	}

	if err := tt.RightClick("Parent"); err != nil {
		t.Fatal(err)
	}
	menu := tt.Menu()
	for _, want := range []string{"折叠子会话", "重命名", "置顶", "归档"} {
		found := false
		for _, m := range menu {
			if m == want {
				found = true
			}
		}
		if !found {
			t.Fatalf("menu %v missing %q", menu, want)
		}
	}
	if err := tt.ChooseMenuItem("折叠子会话"); err != nil {
		t.Fatal(err)
	}
	if tt.HasText("Child") {
		t.Fatal("menu fold did not hide children")
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Errorf("untracked reads: %v", u)
	}
}

func TestRenameDialogFailureKeepsTypedText(t *testing.T) {
	i18n.Set("zh")
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Label: "Original", Title: "Original", Repo: "/r/a"}})

	var a *actions
	tt := ui.NewTester(func() {
		app.Attach(ui.Current())
		collapsed := ui.NewSignalFunc(map[string]bool{}, maps.Equal)
		a = newActions(app, ui.Current(), collapsed)
		ui.Column().Style(s.Width(s.Fill), s.Height(s.Fill)).Children(func() {
			renameDialog(a)
		})
	}, 500, 400)
	if a == nil {
		t.Fatal("actions not made")
	}
	a.openRename("t1", "Original")
	tt.Frame()
	if !tt.HasText("重命名") {
		t.Fatalf("rename dialog missing: %q", tt.Texts())
	}
	a.renameText.Set("")
	a.submitRename()
	tt.Frame()
	if !a.renameOpen.Peek() || a.renameErr.Peek() != "" || a.renameBusy.Peek() {
		t.Fatal("empty name should not submit or error")
	}
	a.renameText.Set("Keep me")
	a.submitRename()
	deadline := 0
	for a.renameBusy.Peek() || a.renameErr.Peek() == "" {
		tt.Frame()
		deadline++
		if deadline > 5000 {
			t.Fatal("rename request did not fail")
		}
		runtime.Gosched()
	}
	if !a.renameOpen.Peek() {
		t.Fatal("dialog closed on failed rename")
	}
	if a.renameText.Peek() != "Keep me" {
		t.Fatalf("typed text lost: %q", a.renameText.Peek())
	}
	shown := false
	for _, text := range tt.Texts() {
		if strings.Contains(text, a.renameErr.Peek()) {
			shown = true
		}
	}
	if !shown {
		t.Fatalf("error %q not shown: %q", a.renameErr.Peek(), tt.Texts())
	}
}

func TestBotsGroupFirstWithChildren(t *testing.T) {
	i18n.Set("zh")
	tasks := []bridge.TaskRow{
		{ID: "p", Label: "Bot", Repo: "/work/x/bots/b1", RepoID: "acme/b1", CreatedAt: "2026-01-01T00:00:00Z"},
		{ID: "c", Label: "Child", Repo: "/work/x/bots/b1", RepoID: "acme/b1", CreatedAt: "2026-01-01T01:00:00Z"},
		{ID: "t", Label: "Task", Repo: "/work/app", RepoID: "acme/app", CreatedAt: "2026-02-01T00:00:00Z"},
		{ID: "u", Label: "Scratch", Repo: "", NoProject: true, CreatedAt: "2026-03-01T00:00:00Z"},
	}
	meta := map[string]Meta{"p": {Connector: "bot"}, "c": {Parent: "p"}}
	items := Build(tasks, meta, nil)
	var keys []string
	for _, it := range items {
		keys = append(keys, it.Key+":"+it.Label)
	}
	want := "[g:~bots:Bot t:p: t:c: g:~ungrouped:未分组 t:u: g:acme/app:app t:t:]"
	if fmt.Sprint(keys) != want {
		t.Fatalf("items = %v, want %s", keys, want)
	}
}

func TestProjectLabelsDisambiguateDuplicateFolderNames(t *testing.T) {
	i18n.Set("zh")
	tasks := []bridge.TaskRow{
		{ID: "a", Label: "A", Repo: "/x/work/app", RepoID: "acme/app", CreatedAt: "2026-01-02T00:00:00Z"},
		{ID: "b", Label: "B", Repo: "/y/app", RepoID: "other/app", CreatedAt: "2026-01-01T00:00:00Z"},
	}
	items := Build(tasks, nil, nil)
	var labels []string
	for _, it := range items {
		if it.Kind == KindGroup {
			labels = append(labels, it.Label)
		}
	}
	if fmt.Sprint(labels) != "[acme/app other/app]" {
		t.Fatalf("group labels = %v, want disambiguated names", labels)
	}
}

func TestActionsSendBridgeOps(t *testing.T) {
	up := websocket.Upgrader{Subprotocols: []string{"rove.v1"}}
	type call struct {
		op   string
		args map[string]any
	}
	calls := make(chan call, 16)
	opened := make(chan struct{}, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := up.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close()
		for {
			_, data, err := conn.ReadMessage()
			if err != nil {
				return
			}
			var req struct {
				ID   int64          `json:"id"`
				Op   string         `json:"op"`
				Args map[string]any `json:"args"`
			}
			if json.Unmarshal(data, &req) != nil {
				return
			}
			if req.Op == "hello" {
				select {
				case opened <- struct{}{}:
				default:
				}
			}
			if req.Op == "task.pin" || req.Op == "task.archive" || req.Op == "task.rename" {
				calls <- call{op: req.Op, args: req.Args}
			}
			conn.WriteJSON(map[string]any{"id": req.ID, "ok": true, "result": map[string]any{}})
		}
	}))
	defer srv.Close()
	cfg, err := bridge.ParseConfig(srv.URL, "")
	if err != nil {
		t.Fatal(err)
	}
	app := state.New(cfg, "")
	defer app.Close()
	a := newActions(app, nil, ui.NewSignalFunc(map[string]bool{}, maps.Equal))
	app.Start()
	select {
	case <-opened:
	case <-time.After(3 * time.Second):
		t.Fatal("bridge not connected")
	}
	wait := func(what string) call {
		t.Helper()
		select {
		case c := <-calls:
			return c
		case <-time.After(3 * time.Second):
			t.Fatalf("timed out waiting for %s", what)
			return call{}
		}
	}
	a.togglePin("t1", true)
	if c := wait("pin"); c.op != "task.pin" || c.args["taskId"] != "t1" || c.args["pinned"] != true {
		t.Fatalf("pin = %+v", c)
	}
	a.archive("t1")
	if c := wait("archive"); c.op != "task.archive" || c.args["taskId"] != "t1" || c.args["archived"] != true {
		t.Fatalf("archive = %+v", c)
	}
	a.openRename("t1", "New name")
	a.submitRename()
	if c := wait("rename"); c.op != "task.rename" || c.args["taskId"] != "t1" || c.args["title"] != "New name" {
		t.Fatalf("rename = %+v", c)
	}
}

func TestActionFailureShowsToast(t *testing.T) {
	i18n.Set("zh")
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	var a *actions
	tt := ui.NewTester(func() {
		app.Attach(ui.Current())
		a = newActions(app, ui.Current(), ui.NewSignalFunc(map[string]bool{}, maps.Equal))
		ui.Box().Style(s.Width(s.Fill), s.Height(s.Fill))
	}, 500, 400)
	notConnected := i18n.T("sessions.notConnected")
	a.togglePin("t1", true)
	deadline := 0
	for !tt.HasText(notConnected) {
		tt.Frame()
		deadline++
		if deadline > 5000 {
			t.Fatalf("failure toast missing: %q", tt.Texts())
		}
		runtime.Gosched()
	}
}

func TestMetaFromDecodedTasks(t *testing.T) {
	var payload bridge.TasksPayload
	raw := `{"rev":2,"tasks":[
		{"id":"c","parentTaskId":"p","connector":"bot","botSaid":{"text":"hi","from":"you","fresh":true},"activity":{"since":12345},"rowStatus":{"kind":"unseen"}},
		{"id":"p","connector":"task","botSaid":{"fresh":true},"rowStatus":{"kind":"running"}}
	]}`
	if err := json.Unmarshal([]byte(raw), &payload); err != nil {
		t.Fatal(err)
	}
	meta := metaFromTasks(payload.Tasks)
	child := meta["c"]
	if child.Parent != "p" || child.Connector != "bot" || child.ActivitySince != 12345 || !child.Unread {
		t.Fatalf("child meta = %+v", child)
	}
	parent := meta["p"]
	if parent.Parent != "" || parent.Connector != "task" || parent.Unread {
		t.Fatalf("parent meta = %+v", parent)
	}
}

func TestEmptySidebarShowsEmptyText(t *testing.T) {
	i18n.Set("zh")
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	tt := ui.NewTester(func() { View(app, nil) }, 320, 600)
	tt.Frame()
	if tt.HasText("还没有会话") {
		t.Fatalf("empty text shown before payload: %q", tt.Texts())
	}
	app.Loaded.Set(true)
	tt.Frame()
	if !tt.HasText("还没有会话") {
		t.Fatalf("empty text missing: %q", tt.Texts())
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Errorf("untracked reads: %v", u)
	}
}
