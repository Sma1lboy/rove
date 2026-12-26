package bots

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/bridge"
	"rove-native/internal/state"
)

func testApp(t *testing.T) *state.App {
	t.Helper()
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	t.Cleanup(app.Close)
	return app
}

func TestBotDirectory(t *testing.T) {
	p := Payload{
		Tasks: []Task{
			{ID: "b1", Label: "Scout", Repo: "/r/bots/scout", Connector: "bot", Engine: &Engine{Name: "Claude"}, Model: "sonnet"},
			{ID: "b2", Label: "Writer", Repo: "/r/bots/writer", Connector: "bot"},
			{ID: "c1", Label: "Chat", Repo: "/r/bots/scout", Connector: "bot-chat", ParentTaskID: "b1"},
			{ID: "t1", Label: "Task", Repo: "/r/app"},
		},
		Archived: []Task{{ID: "b3", Label: "Old", Repo: "/r/bots/old", Connector: "bot", Archived: true}},
	}
	dir := BotDirectory(p, "visible", "")
	if dir.CountV != 2 || dir.CountH != 1 || len(dir.Visible) != 2 || dir.Empty {
		t.Fatalf("visible dir = %+v", dir)
	}
	dir = BotDirectory(p, "hidden", "")
	if len(dir.Visible) != 1 || dir.Visible[0].ID != "b3" {
		t.Fatalf("hidden dir = %+v", dir)
	}
	dir = BotDirectory(p, "visible", "son")
	if len(dir.Visible) != 1 || dir.Visible[0].ID != "b1" || dir.Term != "son" {
		t.Fatalf("search dir = %+v", dir)
	}
	dir = BotDirectory(p, "visible", "nothing")
	if len(dir.Visible) != 0 || dir.Term != "nothing" {
		t.Fatalf("empty search = %+v", dir)
	}
	empty := BotDirectory(Payload{}, "visible", "")
	if !empty.Empty {
		t.Fatal("no bots should be empty")
	}
}

func TestBotLineAndPose(t *testing.T) {
	task := Task{ID: "b1", Status: "in_progress"}
	line := botLine(task, 0)
	if line.Kind != "none" {
		t.Fatalf("idle line = %+v", line)
	}
	task.RowStatus = &Status{Kind: "running"}
	if l := botLine(task, 0); l.Kind != "working" {
		t.Fatalf("running line = %+v", l)
	}
	if p := botPose(task, 0); p != avatar.Working {
		t.Fatalf("running pose = %v", p)
	}
	if l := botLine(task, 2); l.Kind != "waiting" {
		t.Fatalf("asks should make it wait: %+v", l)
	}
	if p := botPose(task, 2); p != avatar.Waiting {
		t.Fatalf("waiting pose = %v", p)
	}
	task.BotSaid = &BotSaid{Text: "All done", Fresh: true}
	task.RowStatus = &Status{Kind: "unseen"}
	if l := botLine(task, 0); l.Kind != "said" || l.Text != "All done" || !l.Unread {
		t.Fatalf("said line = %+v", l)
	}
	if p := botPose(task, 0); p != avatar.Done {
		t.Fatalf("done pose = %v", p)
	}
	task.BotSaid = &BotSaid{Text: "quiet", Quiet: true}
	task.RowStatus = &Status{Kind: "running"}
	if p := botPose(task, 0); p != avatar.Idle {
		t.Fatalf("quiet working pose = %v", p)
	}
	task.RowStatus = &Status{Kind: "attention", Reason: "rate_limited", AutoResumes: true}
	if p := botPose(task, 0); p != avatar.Asleep {
		t.Fatalf("auto resume pose = %v", p)
	}
	if state := botStateLabel(task, 0); state == "" {
		t.Fatal("attention should have a state label")
	}
	task.RowStatus = &Status{Kind: "attention", Reason: "dead"}
	if p := botPose(task, 0); p != avatar.Failed {
		t.Fatalf("dead pose = %v", p)
	}
	task.Status = "error"
	task.RowStatus = nil
	if p := botPose(task, 0); p != avatar.Failed {
		t.Fatalf("error pose = %v", p)
	}
	task.RowStatus = &Status{Kind: "busy", Reason: "deleting"}
	if state := botStateLabel(task, 0); state == "" {
		t.Fatal("deleting should have a label")
	}
}

func TestBotNeedsCount(t *testing.T) {
	tasks := []Task{
		{ID: "b", Connector: "bot", Label: "Bot"},
		{ID: "w1", ParentTaskID: "b", RowStatus: &Status{Kind: "needs-input"}},
		{ID: "w2", ParentTaskID: "b", Status: "in_progress", RowStatus: &Status{Kind: "attention"}},
		{ID: "w3", ParentTaskID: "b", Status: "in_progress", RowStatus: &Status{Kind: "running"}},
	}
	gates := []Gate{
		{ID: "g1", TaskID: "w1", Status: "open"},
		{ID: "g2", TaskID: "other", Status: "open"},
		{ID: "g3", TaskID: "w3", Status: "answered"},
	}
	if n := botNeedsCount(tasks[0], tasks, gates); n != 2 {
		t.Fatalf("needs = %d, want 2 (one ask + one stuck worker)", n)
	}
	if got := BotChats(tasks[0], []Task{
		{ID: "b", Connector: "bot"},
		{ID: "c1", Connector: "bot-chat", ParentTaskID: "b"},
		{ID: "c2", Connector: "task", ParentTaskID: "b"},
		{ID: "c3", Connector: "bot-chat", ParentTaskID: "x"},
	}); len(got) != 1 || got[0].ID != "c1" {
		t.Fatalf("chats = %+v", got)
	}
	if got := BotFamily(tasks[0], tasks); len(got) != 3 {
		t.Fatalf("family = %d", len(got))
	}
}

func TestMentionHelpers(t *testing.T) {
	cases := []struct {
		text  string
		query string
		at    int
	}{
		{"hi @", "", 3},
		{"@al", "al", 0},
		{"hello @al", "al", 6},
		{"hello @al there", "", -1},
		{"mail a@b.com", "", -1},
		{"@everyone ", "", -1},
	}
	for _, c := range cases {
		q, at := mentionToken(c.text)
		if q != c.query || at != c.at {
			t.Errorf("mentionToken(%q) = %q, %d; want %q, %d", c.text, q, at, c.query, c.at)
		}
	}
	group := BotGroup{Members: []GroupMember{
		{ID: "1", TaskID: "t1", Name: "Scout", Handle: "Scout"},
		{ID: "2", TaskID: "t2", Name: "Writer", Handle: "writer"},
		{ID: "3", TaskID: "t3", Name: "Reviewer", Handle: "reviewer"},
	}}
	if got := mentionChoices(group, "wr"); len(got) != 1 || got[0].Handle != "writer" {
		t.Fatalf("choices = %+v", got)
	}
	if got := mentionChoices(group, ""); len(got) != 3 || got[0].Handle != "Scout" {
		t.Fatalf("all choices = %+v", got)
	}
	sig := ui.NewSignal("hello @wr")
	insertMention(sig, nil, "writer")
	if sig.Peek() != "hello @writer " {
		t.Fatalf("insert replace = %q", sig.Peek())
	}
	sig.Set("hello")
	insertMention(sig, nil, "writer")
	if sig.Peek() != "hello @writer " {
		t.Fatalf("insert append = %q", sig.Peek())
	}
}

func TestSaveGroupValidationAndArgs(t *testing.T) {
	app := testApp(t)
	var mu sync.Mutex
	var lastArgs map[string]any
	m := newTestModel(app, func(ctx context.Context, op string, args any, out any) error {
		mu.Lock()
		lastArgs = args.(map[string]any)
		mu.Unlock()
		if out != nil {
			_ = json.Unmarshal([]byte(`{"id":"g1","name":"Team","seq":0,"updated":7}`), out)
		}
		return nil
	})
	m.Payload.Set(Payload{Tasks: []Task{
		{ID: "t1", Label: "Scout", Repo: "/bots/scout", Connector: "bot"},
		{ID: "t2", Label: "Writer", Repo: "/bots/writer", Connector: "bot"},
		{ID: "t3", Label: "Other", Repo: "/bots/other", Connector: "bot"},
	}})
	m.GroupName.Set("Team")
	m.ToggleGroupPick("t1")
	if _, err := m.SaveGroupSync(context.Background()); err == nil {
		t.Fatal("one member should be refused")
	}
	m.ToggleGroupPick("t2")
	group, err := m.SaveGroupSync(context.Background())
	if err != nil || group.ID != "g1" {
		t.Fatalf("save = %+v err=%v", group, err)
	}
	mu.Lock()
	args := lastArgs
	mu.Unlock()
	if args["name"] != "Team" {
		t.Fatalf("args name = %v", args["name"])
	}
	members := args["members"].([]map[string]any)
	if len(members) != 2 {
		t.Fatalf("members = %+v", members)
	}
	seen := map[string]bool{}
	for _, mem := range members {
		seen[mem["id"].(string)+":"+mem["taskId"].(string)] = true
	}
	if !seen["scout:t1"] || !seen["writer:t2"] {
		t.Fatalf("member refs = %+v", members)
	}
	m.GroupList.Set([]BotGroup{{ID: "g1", Name: "Team", Updated: 99}})
	m.GroupEditID.Set("g1")
	m.ToggleGroupPick("t3")
	_, err = m.SaveGroupSync(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	mu.Lock()
	if lastArgs["id"] != "g1" || lastArgs["updated"] != int64(99) {
		t.Fatalf("edit args = %+v", lastArgs)
	}
	mu.Unlock()
}

func TestSendGroupDedupeAndDraftKept(t *testing.T) {
	app := testApp(t)
	var mu sync.Mutex
	calls := 0
	fail := true
	block := false
	started := make(chan struct{})
	release := make(chan struct{})
	m := newTestModel(app, func(ctx context.Context, op string, args any, out any) error {
		if op != "bots.groupSend" {
			return nil
		}
		mu.Lock()
		calls++
		first := calls == 1
		shouldFail := fail
		mu.Unlock()
		if block && first {
			close(started)
			<-release
		}
		if shouldFail {
			return errors.New("boom")
		}
		return nil
	})
	m.Thread.Set(GroupThread{Group: BotGroup{ID: "g1", Updated: 5}})
	key := groupDraftKey("g1")
	m.SetDraft(key, "hello group")
	m.SendGroup("g1", "hello group", 5, "")
	for m.InFlight("group-send:g1") {
		time.Sleep(time.Millisecond)
	}
	if m.GroupErr.Peek() == "" || m.Draft(key) != "hello group" {
		t.Fatalf("after failure err=%q draft=%q", m.GroupErr.Peek(), m.Draft(key))
	}
	mu.Lock()
	fail = false
	block = true
	calls = 0
	mu.Unlock()
	m.SendGroup("g1", "hello group", 5, "")
	<-started
	m.SendGroup("g1", "hello group", 5, "")
	close(release)
	for m.InFlight("group-send:g1") {
		time.Sleep(time.Millisecond)
	}
	mu.Lock()
	got := calls
	mu.Unlock()
	if got != 1 {
		t.Fatalf("duplicate send called the op %d times", got)
	}
	if m.GroupErr.Peek() != "" || m.Draft(key) != "" {
		t.Fatalf("after success err=%q draft=%q", m.GroupErr.Peek(), m.Draft(key))
	}
}

func TestCreateBotValidationAndArgs(t *testing.T) {
	app := testApp(t)
	var mu sync.Mutex
	var gotOp string
	var gotArgs map[string]any
	m := newTestModel(app, func(ctx context.Context, op string, args any, out any) error {
		mu.Lock()
		gotOp = op
		gotArgs = args.(map[string]any)
		mu.Unlock()
		if out != nil {
			_ = json.Unmarshal([]byte(`{"taskId":"new1"}`), out)
		}
		return nil
	})
	m.Payload.Set(Payload{Tasks: []Task{{ID: "b1", Label: "Scout", Repo: "/bots/scout", Connector: "bot"}}})
	m.NewName.Set("")
	if _, err := m.CreateBotSync(context.Background()); err == nil {
		t.Fatal("empty name should error")
	}
	m.NewName.Set("scout")
	if _, err := m.CreateBotSync(context.Background()); err == nil {
		t.Fatal("duplicate name should error")
	}
	m.NewName.Set("Helper")
	m.NewPurpose.Set("Watch pull requests")
	m.NewEngine.Set("claude")
	m.NewLook.Set(avatar.Look{Shape: "cloud", Color: "#3b93f0"})
	m.NewCheckins.Set(false)
	m.NewAsks.Set(true)
	id, err := m.CreateBotSync(context.Background())
	if err != nil || id != "new1" {
		t.Fatalf("create = %q %v", id, err)
	}
	mu.Lock()
	defer mu.Unlock()
	if gotOp != "bots.createAsking" {
		t.Fatalf("op = %s", gotOp)
	}
	if gotArgs["name"] != "Helper" || gotArgs["engine"] != "claude" || gotArgs["prompt"] != "Watch pull requests" {
		t.Fatalf("args = %+v", gotArgs)
	}
	if gotArgs["checkins"] != false {
		t.Fatalf("checkins = %v", gotArgs["checkins"])
	}
	if hello, _ := gotArgs["hello"].(string); !strings.HasPrefix(hello, "[wake] ") {
		t.Fatalf("hello = %q", gotArgs["hello"])
	}
}

func TestCreateChatReusesCreatedChat(t *testing.T) {
	app := testApp(t)
	var mu sync.Mutex
	chatNews := 0
	sends := 0
	failSend := true
	var sendTask string
	m := newTestModel(app, func(ctx context.Context, op string, args any, out any) error {
		mu.Lock()
		defer mu.Unlock()
		switch op {
		case "bots.chatNew":
			chatNews++
			if args.(map[string]any)["title"] != "hello world" {
				t.Errorf("title = %v", args.(map[string]any)["title"])
			}
			if out != nil {
				_ = json.Unmarshal([]byte(`{"taskId":"c1"}`), out)
			}
			return nil
		case "tab.send":
			sends++
			sendTask = args.(map[string]any)["taskId"].(string)
			if failSend {
				return errors.New("engine gone")
			}
			return nil
		}
		return nil
	})
	m.NewConvText.Set("hello world\nmore")
	id, err := m.CreateChatSync(context.Background(), "b1")
	if err == nil || id != "c1" {
		t.Fatalf("first = %q %v", id, err)
	}
	mu.Lock()
	failSend = false
	mu.Unlock()
	id2, err := m.CreateChatSync(context.Background(), "b1")
	if err != nil || id2 != "c1" {
		t.Fatalf("second = %q %v", id2, err)
	}
	mu.Lock()
	if chatNews != 1 {
		t.Fatalf("chatNew called %d times", chatNews)
	}
	if sends != 2 || sendTask != "c1" {
		t.Fatalf("sends = %d task=%q", sends, sendTask)
	}
	mu.Unlock()
}

func TestFileMergeAdded(t *testing.T) {
	app := testApp(t)
	m := newTestModel(app, func(context.Context, string, any, any) error { return nil })
	m.SetDraft("file/b1/SOUL.md", "old")
	m.fileBase["b1/SOUL.md"] = "old"
	m.fileConflict["b1/SOUL.md"] = "old\nnew line"
	m.MergeFileAdded("b1", "SOUL.md")
	if got := m.Draft("file/b1/SOUL.md"); got != "old\nnew line" {
		t.Fatalf("draft = %q", got)
	}
	if _, ok := m.FileConflict("b1", "SOUL.md"); ok {
		t.Fatal("conflict should clear after merging")
	}
	if base := m.FileBase("b1", "SOUL.md"); base != "old\nnew line" {
		t.Fatalf("base = %q", base)
	}
}

func TestGroupTurnsAndBusy(t *testing.T) {
	history := []GroupTurn{{Seq: 1}, {Seq: 2}}
	cur := &GroupTurn{Seq: 2, Open: true}
	turns := groupTurns(history, cur)
	if len(turns) != 2 || !turns[1].Open {
		t.Fatalf("turns = %+v", turns)
	}
	cur = &GroupTurn{Seq: 3}
	turns = groupTurns(history, cur)
	if len(turns) != 3 || turns[2].Seq != 3 {
		t.Fatalf("turns = %+v", turns)
	}
	if !groupBusy(&GroupTurn{Open: true}) || !groupBusy(&GroupTurn{Replies: []GroupReply{{State: "pending"}}}) {
		t.Fatal("open or pending turn should be busy")
	}
	if groupBusy(&GroupTurn{Replies: []GroupReply{{State: "done"}}}) {
		t.Fatal("done turn is not busy")
	}
	if !threadBusy(GroupThread{Queue: []GroupQueued{{ID: "q1"}}}) {
		t.Fatal("live queued item makes thread busy")
	}
	if threadBusy(GroupThread{Queue: []GroupQueued{{ID: "q1", State: "stale"}}}) {
		t.Fatal("stale queue item does not make thread busy")
	}
}
