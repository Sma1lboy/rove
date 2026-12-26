package sessions

import (
	"fmt"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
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

	items := Build(tasks, nil)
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

	collapsed := Build(tasks, map[string]bool{"~ungrouped": true, "/work/alpha": true})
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
