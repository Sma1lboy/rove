package inbox

import (
	"context"
	"encoding/json"
	"errors"
	"sync"
	"testing"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/state"
)

func testApp(t *testing.T) *state.App {
	t.Helper()
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	t.Cleanup(app.Close)
	return app
}

func TestDecodePayload(t *testing.T) {
	raw := `{
		"rev": 4,
		"tasks": [{"id":"t1","title":"Task","label":"Label","repo":"/r/app","connector":"bot","botSaid":{"text":"hi"},"rowStatus":{"kind":"running"}}],
		"attention": [
			{"taskId":"t1","tabId":null,"state":"decision_needed","unread":true,"at":1700,"episodeKey":"e1","gateId":"g-1","interrupted":{"reason":"restart","startedAt":1,"stoppedAt":2,"needs":"a"}},
			{"taskId":null,"tabId":null,"state":"routine_failed","at":1800,"gateId":"g-2"}
		],
		"gates": [{"id":"g-1","taskId":"t1","tabId":null,"question":"Pick","options":[{"key":"a","label":"A","detail":"d"}],"recommended":"a","group":"grp","status":"open","look":{"shape":"cloud","color":"#8b5cf6"}}]
	}`
	var p Payload
	if err := json.Unmarshal([]byte(raw), &p); err != nil {
		t.Fatal(err)
	}
	if p.Rev != 4 || len(p.Tasks) != 1 || len(p.Attention) != 2 || len(p.Gates) != 1 {
		t.Fatalf("decoded = %+v", p)
	}
	if p.Tasks[0].Connector != "bot" || p.Tasks[0].BotSaid == nil || p.Tasks[0].BotSaid.Text != "hi" {
		t.Errorf("task = %+v", p.Tasks[0])
	}
	if p.Attention[0].TabID != "" || p.Attention[0].GateID != "g-1" {
		t.Errorf("attention[0] = %+v", p.Attention[0])
	}
	if p.Attention[0].Interrupted == nil || p.Attention[0].Interrupted.Needs == nil || *p.Attention[0].Interrupted.Needs != "a" {
		t.Errorf("interrupted = %+v", p.Attention[0].Interrupted)
	}
	if p.Attention[1].TaskID != "" || !isRoutineState(p.Attention[1].State) {
		t.Errorf("attention[1] = %+v", p.Attention[1])
	}
	g := p.Gates[0]
	if g.Group != "grp" || len(g.Options) != 1 || g.Options[0].Detail != "d" {
		t.Errorf("gate = %+v", g)
	}
	if look, ok := GateLookOf(g); !ok || look.Shape != "cloud" || look.Color != "#8b5cf6" {
		t.Errorf("look = %+v ok=%v", look, ok)
	}
}

func TestSectionsAndAttentionOrder(t *testing.T) {
	cases := map[string]Attention{
		SectionDecisions:  {State: "permission_needed"},
		SectionExceptions: {State: "rate_limited"},
		SectionReview:     {State: "turn_complete"},
		SectionLater:      {State: "turn_complete", Later: true},
	}
	for want, row := range cases {
		if got := SectionOf(row); got != want {
			t.Errorf("section(%+v) = %q, want %q", row, got, want)
		}
	}
	if SectionOf(Attention{State: "decision_needed", Later: true}) != SectionDecisions {
		t.Error("a decision stays a decision even when later")
	}
	rows := []Attention{
		{TaskID: "b", State: "dead", At: 10, EpisodeKey: "x"},
		{TaskID: "a", State: "decision_needed", At: 20, EpisodeKey: "y"},
		{TaskID: "c", State: "turn_complete", At: 30, EpisodeKey: "z"},
		{TaskID: "d", State: "turn_complete", At: 30, EpisodeKey: "w"},
	}
	got := SortAttention(rows, []string{"d", "c", "a", "b"})
	order := []string{got[0].TaskID, got[1].TaskID, got[2].TaskID, got[3].TaskID}
	want := []string{"a", "b", "d", "c"}
	for i := range want {
		if order[i] != want[i] {
			t.Fatalf("order = %v, want %v", order, want)
		}
	}
}

func TestAvailableAttentionFiltersDeadTabs(t *testing.T) {
	p := Payload{
		Tasks: []Task{{ID: "t1"}, {ID: "t2", Deleting: true}},
		Attention: []Attention{
			{TaskID: "t1", TabID: "tab-1", State: "turn_complete"},
			{TaskID: "t1", TabID: "tab-9", State: "turn_complete"},
			{TaskID: "t1", TabID: "tab-9", State: "report_missing"},
			{TaskID: "t2", TabID: "tab-1", State: "turn_complete"},
			{TaskID: "missing", State: "decision_needed", GateID: "g-1"},
		},
	}
	tabs := map[string][]Tab{"t1": {{ID: "tab-1"}}}
	got := AvailableAttention(p, tabs)
	if len(got) != 3 {
		t.Fatalf("available = %d rows: %+v", len(got), got)
	}
	if got[0].TabID != "tab-1" || got[1].State != "report_missing" || got[2].GateID != "g-1" {
		t.Errorf("rows = %+v", got)
	}
	if len(AvailableAttention(p, nil)) != 4 {
		t.Error("without tab knowledge a row should stay available")
	}
}

func basePayload() Payload {
	return Payload{
		Tasks: []Task{
			{ID: "t1", Label: "Fix login", Repo: "/r/app", Branch: "fix-login"},
			{ID: "bot1", Label: "Scout", Repo: "/bots/scout", Connector: "bot"},
			{ID: "chat1", Label: "Chat A", Repo: "/bots/scout", Connector: "bot-chat", ParentTaskID: "bot1"},
		},
		Attention: []Attention{
			{TaskID: "t1", TabID: "tab-1", State: "turn_complete", At: 100, EpisodeKey: "ep1"},
			{TaskID: "t1", TabID: "tab-1", State: "decision_needed", At: 200, EpisodeKey: "ep2", GateID: "g-1"},
			{TaskID: "t1", TabID: "tab-1", State: "decision_needed", At: 210, EpisodeKey: "ep3", GateID: "g-2"},
			{TaskID: "chat1", TabID: "tab-1", State: "turn_complete", At: 300, EpisodeKey: "ep4"},
		},
		Gates: []Gate{
			{ID: "g-1", TaskID: "t1", TabID: "tab-1", Question: "Pick A?", Options: []Option{{Key: "a", Label: "A"}, {Key: "b", Label: "B"}}, Group: "grp", Status: "open"},
			{ID: "g-2", TaskID: "t1", TabID: "tab-1", Question: "Pick B?", Options: []Option{{Key: "x", Label: "X"}}, Group: "grp", Status: "open"},
			{ID: "g-3", TaskID: "t1", TabID: "tab-1", Question: "Owed?", Status: "answered", Answer: &GateAnswer{Option: "a"}},
		},
	}
}

func TestBuildCardsGroupsGatesAndPeek(t *testing.T) {
	p := basePayload()
	p.Attention = append(p.Attention, Attention{TaskID: "t1", TabID: "tab-1", State: "decision_needed", At: 400, EpisodeKey: "ep5", GateID: "g-3"})
	tabs := map[string][]Tab{
		"t1":    {{ID: "tab-1", Title: "engine"}},
		"chat1": {{ID: "tab-1", Title: "chat"}},
	}
	cards := BuildCards(p, tabs, nil)
	if len(cards) != 4 {
		t.Fatalf("cards = %d: %+v", len(cards), cards)
	}
	var group, owed, chat, review Card
	for _, c := range cards {
		switch c.Key {
		case "a:gates:grp":
			group = c
		case "a:ep5":
			owed = c
		case "a:ep4":
			chat = c
		case "a:ep1":
			review = c
		}
	}
	if group.Key == "" || len(group.GroupGates) != 2 || group.Subtitle != "Pick A?" {
		t.Errorf("group card = %+v", group)
	}
	if !owed.Owed || owed.Subtitle != "Owed?" {
		t.Errorf("owed card = %+v", owed)
	}
	if chat.Project != "Scout" || chat.Bot == nil || chat.Bot.ID != "bot1" {
		t.Errorf("bot chat card = %+v", chat)
	}
	if review.Project != "app" || review.Label != "Fix login" {
		t.Errorf("review card = %+v", review)
	}
	peek := BuildPeek(group, p)
	if peek == nil || peek.Mode != PeekGate || len(peek.Gates) != 2 {
		t.Fatalf("group peek = %+v", peek)
	}
	owedPeek := BuildPeek(owed, p)
	if owedPeek == nil || owedPeek.Mode != PeekOwed {
		t.Fatalf("owed peek = %+v", owedPeek)
	}
	replyPeek := BuildPeek(review, p)
	if replyPeek == nil || replyPeek.Mode != PeekReply || replyPeek.TabID != "tab-1" {
		t.Fatalf("reply peek = %+v", replyPeek)
	}
	if maskPeek := BuildPeek(review, Payload{Tasks: p.Tasks, Attention: p.Attention}); maskPeek == nil {
		t.Error("without tabs a reply row is still peekable")
	}
	skipped := BuildCards(p, tabs, map[string]bool{"g-1": true, "g-2": true})
	for _, c := range skipped {
		if c.Key == "a:gates:grp" {
			t.Fatal("skipped gates should hide their group card")
		}
	}
	ext := Payload{
		Tasks:     []Task{{ID: "ext1", Connector: "inbox", Label: "CI"}},
		Attention: []Attention{{TaskID: "ext1", State: "decision_needed", At: 1, EpisodeKey: "e-ext1", Label: "CI"}},
	}
	extCards := BuildCards(ext, nil, nil)
	if len(extCards) != 1 {
		t.Fatalf("external cards = %+v", extCards)
	}
	extPeek := BuildPeek(extCards[0], ext)
	if extPeek == nil || extPeek.Mode != PeekMessage {
		t.Fatalf("external peek = %+v", extPeek)
	}
}

func TestGateAnswerDedupe(t *testing.T) {
	app := testApp(t)
	var mu sync.Mutex
	var calls []map[string]any
	m := newTestModel(app, func(ctx context.Context, op string, args any, out any) error {
		mu.Lock()
		defer mu.Unlock()
		if op == "gate.answer" {
			calls = append(calls, args.(map[string]any))
		}
		if reply, ok := out.(*GateReply); ok {
			reply.Delivered = true
		}
		return nil
	})
	gate := Gate{ID: "g-1@machine", TaskID: "t1", Options: []Option{{Key: "a", Label: "A"}}}
	accepted, reply, err := m.AnswerSync(context.Background(), gate, "a", "")
	if err != nil || !accepted || !reply.Delivered {
		t.Fatalf("first answer = %v %+v %v", accepted, reply, err)
	}
	accepted, _, err = m.AnswerSync(context.Background(), gate, "a", "")
	if err != nil || accepted {
		t.Fatalf("duplicate answer accepted=%v err=%v", accepted, err)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(calls) != 1 {
		t.Fatalf("gate.answer called %d times", len(calls))
	}
	args := calls[0]
	if args["gateId"] != "g-1@machine" || args["option"] != "a" || args["background"] != true {
		t.Errorf("args = %+v", args)
	}
	if _, ok := args["text"]; ok {
		t.Errorf("option answer must not send text: %+v", args)
	}
}

func TestGateAnswerInFlightAndRetryAfterError(t *testing.T) {
	app := testApp(t)
	var mu sync.Mutex
	count := 0
	fail := true
	inFlight := make(chan struct{})
	release := make(chan struct{})
	m := newTestModel(app, func(ctx context.Context, op string, args any, out any) error {
		mu.Lock()
		count++
		shouldFail := fail
		id := count
		mu.Unlock()
		if op == "gate.answer" && !shouldFail && out != nil {
			out.(*GateReply).Delivered = true
		}
		if id == 1 {
			close(inFlight)
			<-release
		}
		if shouldFail {
			return errors.New("engine gone")
		}
		return nil
	})
	gate := Gate{ID: "g-2", TaskID: "t1"}
	m.claim("gate:g-2")
	if accepted, _, _ := m.AnswerSync(context.Background(), gate, "", "hi"); accepted {
		t.Fatal("answer while in flight must be ignored")
	}
	m.release("gate:g-2")

	m.answerGateAsync(gate, "a", "")
	<-inFlight
	m.answerGateAsync(gate, "b", "")
	close(release)
	deadline := time.Now().Add(2 * time.Second)
	for m.InFlight("gate:g-2") {
		if time.Now().After(deadline) {
			t.Fatal("answer did not settle")
		}
		time.Sleep(5 * time.Millisecond)
	}
	if m.Chosen.Peek()["g-2"] != "" {
		t.Fatalf("chosen option should clear after failure: %v", m.Chosen.Peek())
	}
	mu.Lock()
	if count != 1 {
		t.Fatalf("calls = %d, want 1", count)
	}
	fail = false
	mu.Unlock()
	accepted, _, err := m.AnswerSync(context.Background(), gate, "", "hi")
	if err != nil || !accepted {
		t.Fatalf("retry after error accepted=%v err=%v", accepted, err)
	}
	mu.Lock()
	if count != 2 {
		t.Fatalf("calls after retry = %d", count)
	}
	mu.Unlock()
}

func TestGatePushDuringFlightDoesNotRetry(t *testing.T) {
	app := testApp(t)
	var mu sync.Mutex
	count := 0
	started := make(chan struct{})
	release := make(chan struct{})
	m := newTestModel(app, func(ctx context.Context, op string, args any, out any) error {
		mu.Lock()
		count++
		mu.Unlock()
		close(started)
		<-release
		if out != nil {
			out.(*GateReply).Delivered = true
		}
		return nil
	})
	gate := Gate{ID: "g-9"}
	m.answerGateAsync(gate, "a", "")
	<-started
	m.publish(Payload{Rev: 2, Gates: nil, Attention: nil})
	close(release)
	deadline := time.Now().Add(2 * time.Second)
	for m.InFlight("gate:g-9") {
		if time.Now().After(deadline) {
			t.Fatal("answer did not settle")
		}
		time.Sleep(time.Millisecond)
	}
	mu.Lock()
	defer mu.Unlock()
	if count != 1 {
		t.Fatalf("gate.answer called %d times after the gate vanished", count)
	}
}

func TestSkipRevertsOnFailure(t *testing.T) {
	app := testApp(t)
	fail := true
	var skippedCalls [][]string
	m := newTestModel(app, func(ctx context.Context, op string, args any, out any) error {
		a := args.(map[string]any)
		ids := a["gateIds"].([]string)
		skippedCalls = append(skippedCalls, ids)
		if fail {
			return &bridge.APIError{Code: "GATE_NOT_OPEN", Message: "gone"}
		}
		return nil
	})
	if err := m.SkipSync(context.Background(), []string{"g-1", "g-2"}); err == nil {
		t.Fatal("expected error")
	}
	if m.Skipped.Peek()["g-1"] || m.Skipped.Peek()["g-2"] {
		t.Fatal("skipped gates must come back after a failed skip")
	}
	fail = false
	if err := m.SkipSync(context.Background(), []string{"g-1"}); err != nil {
		t.Fatal(err)
	}
	if !m.Skipped.Peek()["g-1"] {
		t.Fatal("skipped gate should be hidden")
	}
	if len(skippedCalls) != 2 {
		t.Fatalf("skip calls = %v", skippedCalls)
	}
}

func TestReplyDraftKeptAndOnceTokenReused(t *testing.T) {
	app := testApp(t)
	var mu sync.Mutex
	var onceTokens []string
	mode := "uncertain"
	m := newTestModel(app, func(ctx context.Context, op string, args any, out any) error {
		mu.Lock()
		defer mu.Unlock()
		if op != "tab.send" {
			return nil
		}
		a := args.(map[string]any)
		onceTokens = append(onceTokens, a["once"].(string))
		if a["aside"] != true || a["taskId"] != "t1" || a["tabId"] != "tab-1" {
			t.Errorf("tab.send args = %+v", a)
		}
		switch mode {
		case "uncertain":
			return &bridge.APIError{Code: "NOT_CONNECTED", Sent: true}
		case "refused":
			return nil
		default:
			out.(*bridge.SendReply).Delivered = true
			return nil
		}
	})
	key := replyDraftKey("t1", "tab-1")
	m.SetDraft(key, "hello")
	accepted, _, err := m.SendReplySync(context.Background(), key, "t1", "tab-1", "hello")
	if !accepted || err == nil {
		t.Fatalf("uncertain send accepted=%v err=%v", accepted, err)
	}
	if m.Draft(key) != "hello" {
		t.Fatalf("draft lost after failed send: %q", m.Draft(key))
	}
	_, _, _ = m.SendReplySync(context.Background(), key, "t1", "tab-1", "hello")
	mu.Lock()
	if len(onceTokens) != 2 || onceTokens[0] != onceTokens[1] {
		t.Fatalf("uncertain retry should reuse once token, got %v", onceTokens)
	}
	mode = "refused"
	mu.Unlock()
	accepted, reply, err := m.SendReplySync(context.Background(), key, "t1", "tab-1", "hello")
	if !accepted || err != nil || reply.Delivered {
		t.Fatalf("refused send = %v %+v %v", accepted, reply, err)
	}
	if m.Draft(key) != "hello" {
		t.Fatal("draft lost after refused send")
	}
	mu.Lock()
	mode = "ok"
	mu.Unlock()
	_, _, err = m.SendReplySync(context.Background(), key, "t1", "tab-1", "hello")
	if err != nil {
		t.Fatal(err)
	}
	if m.Draft(key) != "" {
		t.Fatalf("draft not cleared after successful send: %q", m.Draft(key))
	}
	m.claim("reply:t1/tab-1")
	if accepted, _, _ := m.SendReplySync(context.Background(), key, "t1", "tab-1", "again"); accepted {
		t.Fatal("send while in flight must be ignored")
	}
	m.release("reply:t1/tab-1")
}

func TestEpisodeRules(t *testing.T) {
	app := testApp(t)
	var calls []map[string]any
	m := newTestModel(app, func(ctx context.Context, op string, args any, out any) error {
		calls = append(calls, args.(map[string]any))
		return nil
	})
	read := Attention{TaskID: "t1", TabID: "tab-1", State: "turn_complete", Unread: false, EpisodeKey: "e1"}
	if err := m.EpisodeSync(context.Background(), read, "read"); err != nil || len(calls) != 0 {
		t.Fatalf("read of an already-read row should do nothing: %v %v", calls, err)
	}
	gateRow := Attention{TaskID: "t1", GateID: "g-1", State: "decision_needed", Unread: true}
	if err := m.EpisodeSync(context.Background(), gateRow, "later"); err != nil || len(calls) != 0 {
		t.Fatalf("gates cannot be latered: %v %v", calls, err)
	}
	if err := m.EpisodeSync(context.Background(), gateRow, "handle"); err != nil || len(calls) != 0 {
		t.Fatalf("gates cannot be handled: %v %v", calls, err)
	}
	if err := m.EpisodeSync(context.Background(), gateRow, "read"); err != nil {
		t.Fatal(err)
	}
	if len(calls) != 1 || calls[0]["gateId"] != "g-1" || calls[0]["action"] != "read" {
		t.Fatalf("gate read args = %v", calls)
	}
	row := Attention{TaskID: "t1", TabID: "tab-1", State: "turn_complete", Unread: true, EpisodeKey: "e1", At: 55}
	if err := m.EpisodeSync(context.Background(), row, "later"); err != nil {
		t.Fatal(err)
	}
	if len(calls) != 2 || calls[1]["key"] != "e1" || calls[1]["action"] != "later" || calls[1]["at"] != float64(55) {
		t.Fatalf("attention args = %v", calls[1])
	}
}

type fakeClock struct {
	fns      []func()
	canceled []bool
}

func (c *fakeClock) after(d time.Duration, fn func()) func() {
	idx := len(c.fns)
	c.fns = append(c.fns, fn)
	c.canceled = append(c.canceled, false)
	return func() { c.canceled[idx] = true }
}

func TestHandleAllUndoAndFailures(t *testing.T) {
	app := testApp(t)
	failThird := false
	var handled []string
	m := newTestModel(app, func(ctx context.Context, op string, args any, out any) error {
		a := args.(map[string]any)
		if a["action"] == "handle" {
			handled = append(handled, a["key"].(string))
			if failThird && len(handled) == 2 {
				return errors.New("boom")
			}
		}
		return nil
	})
	clock := &fakeClock{}
	m.clock = clock
	p := Payload{
		Tasks: []Task{{ID: "t1", Branch: "b"}},
		Attention: []Attention{
			{TaskID: "t1", TabID: "tab-1", State: "turn_complete", At: 1, EpisodeKey: "e1"},
			{TaskID: "t1", TabID: "tab-2", State: "turn_complete", At: 2, EpisodeKey: "e2"},
		},
	}
	m.publish(p)
	cards := m.VisibleCards()
	if len(cards) != 2 {
		t.Fatalf("cards = %d", len(cards))
	}
	m.HandleAll(cards)
	if !m.IsHandled(cards[0]) || !m.IsHandled(cards[1]) {
		t.Fatal("handled cards should hide at once")
	}
	if len(handled) != 0 {
		t.Fatal("nothing is sent before the undo window closes")
	}
	m.UndoHandleAll(m.heldToken)
	if m.IsHandled(cards[0]) || !clock.canceled[0] {
		t.Fatal("undo should bring cards back and cancel the timer")
	}
	m.HandleAll(cards)
	failThird = true
	if len(clock.fns) != 2 || clock.canceled[1] {
		t.Fatalf("clock = %+v", clock)
	}
	clock.fns[1]()
	if len(handled) != 2 {
		t.Fatalf("handled calls = %v", handled)
	}
	if !m.IsHandled(cards[0]) || m.IsHandled(cards[1]) {
		t.Fatal("a failed handle should put only that card back")
	}
}

func TestResumeInterrupted(t *testing.T) {
	app := testApp(t)
	var calls []map[string]any
	m := newTestModel(app, func(ctx context.Context, op string, args any, out any) error {
		if op != "task.resumeInterrupted" {
			t.Errorf("op = %s", op)
		}
		calls = append(calls, args.(map[string]any))
		return nil
	})
	if err := m.ResumeSync(context.Background(), nil); err != nil {
		t.Fatal(err)
	}
	if len(calls) != 1 || len(calls[0]) != 0 {
		t.Fatalf("resume all args = %v", calls)
	}
	if err := m.ResumeSync(context.Background(), []Attention{{TaskID: "t1", TabID: "tab-1"}, {TaskID: "t2", TabID: "tab-2"}}); err != nil {
		t.Fatal(err)
	}
	if len(calls) != 3 || calls[1]["taskId"] != "t1" || calls[2]["tabId"] != "tab-2" {
		t.Fatalf("resume args = %v", calls)
	}
}

func TestTailTrimAndBotOwners(t *testing.T) {
	got := tailOf([]string{"", "a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m", "n", "", "  "})
	if len(got) != 12 || got[0] != "c" || got[11] != "n" {
		t.Fatalf("tail = %q", got)
	}
	if tailOf([]string{"", "  "}) != nil {
		t.Fatal("blank tail should be nil")
	}
	tasks := []Task{
		{ID: "b", Label: "Bot", Connector: "bot"},
		{ID: "child", Connector: "task", ParentTaskID: "b"},
		{ID: "grand", Connector: "task", ParentTaskID: "child"},
		{ID: "other", Connector: "bot", Archived: true},
	}
	owners := BotOwners(tasks)
	if owners["b"].ID != "b" || owners["child"].ID != "b" || owners["grand"].ID != "b" {
		t.Fatalf("owners = %+v", owners)
	}
	if _, ok := owners["other"]; ok {
		t.Fatal("archived bots are not owners")
	}
}
