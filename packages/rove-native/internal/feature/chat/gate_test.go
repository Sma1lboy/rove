package chat

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type gateCall struct {
	op   string
	args map[string]any
}

type gateCallHandler func(calls chan gateCall, op string, args any, out any) error

func gateTestModel(t *testing.T) (*state.App, *Model, chan func(), chan gateCall) {
	t.Helper()
	return gateTestModelWith(t, nil)
}

func gateTestModelWith(t *testing.T, custom gateCallHandler) (*state.App, *Model, chan func(), chan gateCall) {
	t.Helper()
	i18n.Set("zh")
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.Select("t1")
	calls := make(chan gateCall, 8)
	block := make(chan struct{})
	m.request = func(ctx context.Context, op string, args any, out any) error {
		if op == "transcript.subscribe" || op == "output.read" {
			<-block
			return nil
		}
		if op != "gate.answer" && op != "gate.skip" && op != "gate.resend" {
			return nil
		}
		call := gateCall{op: op}
		if a, ok := args.(map[string]any); ok {
			call.args = a
		}
		if custom != nil {
			return custom(calls, op, args, out)
		}
		calls <- call
		if reply, ok := out.(*gateAnswerReply); ok {
			*reply = gateAnswerReply{Delivered: true}
		}
		return nil
	}
	posts := make(chan func(), 16)
	m.post = func(fn func()) { posts <- fn }
	m.applyRead(historyOf())
	app.Conn.Set(state.Conn{Status: state.Open})
	return app, m, posts, calls
}

func TestGateCardShowsAboveComposerAndAnswers(t *testing.T) {
	app, m, posts, calls := gateTestModel(t)
	app.Gates.Set([]bridge.GateRow{{
		ID: "g-1", TaskID: "t1", TabID: "tab-1",
		Question: "Pick a route",
		Context:  "This decides the layout.",
		Options: []bridge.GateOption{
			{Key: "fast", Label: "Fast (recommended)", Detail: "Less code"},
			{Key: "thorough", Label: "Thorough", Detail: "More tests"},
		},
		Status: "open",
	}})
	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	tt.Frame()
	for _, want := range []string{"Pick a route", "This decides the layout.", "Fast", "Less code", "Thorough", "More tests"} {
		if !tt.HasText(want) {
			t.Fatalf("gate card missing %q: %q", want, tt.Texts())
		}
	}
	if err := tt.Click("Fast"); err != nil {
		t.Fatalf("recommended option not clickable: %v", err)
	}
	call := waitCh(t, calls, "gate answer request")
	if call.op != "gate.answer" || call.args["gateId"] != "g-1" || call.args["option"] != "fast" || call.args["background"] != true {
		t.Fatalf("gate answer call = %+v", call)
	}
	fn := waitCh(t, posts, "gate answer result")
	fn()
	st := gateUiFor(m, "t1")
	if st.pending.Peek() != "" || st.err.Peek() != "" {
		t.Fatalf("gate state after answer pending=%q err=%q", st.pending.Peek(), st.err.Peek())
	}
	tt.Frame()
	if tt.HasText("Pick a route") {
		t.Fatalf("answered gate card still shown: %q", tt.Texts())
	}
}

func TestGateCardFreeTextAnswers(t *testing.T) {
	app, m, posts, calls := gateTestModel(t)
	app.Gates.Set([]bridge.GateRow{{
		ID: "g-text", TaskID: "t1", Question: "How should this look?",
		Options: []bridge.GateOption{{Key: "plain", Label: "Plain"}},
		Status:  "open",
	}})
	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	tt.Frame()
	if err := tt.Focus(i18n.T("chat.gateAnswerHint")); err != nil {
		t.Fatalf("gate answer field not focusable: %v", err)
	}
	tt.Type("Use a warm tone")
	tt.Key(0, ui.KeyEnter)
	call := waitCh(t, calls, "gate text answer request")
	if call.op != "gate.answer" || call.args["text"] != "Use a warm tone" || call.args["option"] != nil {
		t.Fatalf("gate text call = %+v", call)
	}
	fn := waitCh(t, posts, "gate text answer result")
	fn()
	tt.Frame()
	if tt.HasText("How should this look?") {
		t.Fatalf("gate card still shown after text answer: %q", tt.Texts())
	}
}

func TestGateCardSkipSendsGroupGateIDsAndHidesCard(t *testing.T) {
	app, m, posts, calls := gateTestModel(t)
	app.Gates.Set([]bridge.GateRow{
		{ID: "g-1", TaskID: "t1", Question: "First", Group: "grp", Status: "open",
			Options: []bridge.GateOption{{Key: "a", Label: "A"}}},
		{ID: "g-2", TaskID: "t1", Question: "Second", Group: "grp", Status: "open",
			Options: []bridge.GateOption{{Key: "a", Label: "A"}}},
		{ID: "g-3", TaskID: "t2", Question: "Other task", Status: "open",
			Options: []bridge.GateOption{{Key: "a", Label: "A"}}},
	})
	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	tt.Frame()
	if tt.HasText("Second") || tt.HasText("Other task") {
		t.Fatalf("only one group step should show: %q", tt.Texts())
	}
	if err := tt.Click(i18n.T("chat.gateSkip")); err != nil {
		t.Fatalf("skip not clickable: %v", err)
	}
	call := waitCh(t, calls, "gate skip request")
	if call.op != "gate.skip" {
		t.Fatalf("gate skip op = %q", call.op)
	}
	ids, ok := call.args["gateIds"].([]string)
	if !ok || len(ids) != 2 || ids[0] != "g-1" || ids[1] != "g-2" {
		t.Fatalf("gate skip ids = %#v", call.args["gateIds"])
	}
	tt.Frame()
	if tt.HasText("First") || tt.HasText("Second") {
		t.Fatalf("skipped gates still shown: %q", tt.Texts())
	}
	fn := waitCh(t, posts, "gate skip result")
	fn()
	if st := gateUiFor(m, "t1"); st.pending.Peek() != "" {
		t.Fatalf("gate pending after skip = %q", st.pending.Peek())
	}
}

func TestGateCardStepsNavigateAndShowAnswered(t *testing.T) {
	app, m, posts, calls := gateTestModel(t)
	app.Gates.Set([]bridge.GateRow{
		{ID: "g-1", TaskID: "t1", Question: "First", Group: "grp", Status: "open",
			Options: []bridge.GateOption{{Key: "a", Label: "Alpha"}}},
		{ID: "g-2", TaskID: "t1", Question: "Second", Group: "grp", Status: "open",
			Options: []bridge.GateOption{{Key: "b", Label: "Beta"}}},
	})
	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	tt.Frame()
	if err := tt.Click("Alpha"); err != nil {
		t.Fatalf("alpha not clickable: %v", err)
	}
	<-calls
	fn := waitCh(t, posts, "first answer")
	fn()
	tt.Frame()
	if !tt.HasText("Second") || tt.HasText("First") {
		t.Fatalf("should advance to second question: %q", tt.Texts())
	}
	if !tt.HasText("✓ 1") {
		t.Fatalf("answered step marker missing: %q", tt.Texts())
	}
	if err := tt.Click("✓ 1"); err != nil {
		t.Fatalf("answered tab not clickable: %v", err)
	}
	tt.Frame()
	if want := fmt.Sprintf(i18n.T("chat.gateAnswered"), "Alpha"); !tt.HasText(want) {
		t.Fatalf("answered state missing %q: %q", want, tt.Texts())
	}
	if tt.HasText("Beta") {
		t.Fatalf("answered step still offers choices: %q", tt.Texts())
	}
}

func TestOwedAnswerCardResends(t *testing.T) {
	app, m, posts, calls := gateTestModel(t)
	app.Gates.Set([]bridge.GateRow{{
		ID: "g-owed", TaskID: "t1", Question: "Already answered?",
		Options: []bridge.GateOption{{Key: "a", Label: "Alpha (recommended)"}},
		Status:  "answered", Answer: &bridge.GateAnswer{Option: "a"}, Unsure: true,
	}})
	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	tt.Frame()
	for _, want := range []string{"Alpha", i18n.T("chat.gateUnsure"), i18n.T("chat.gateMayRepeat"), i18n.T("chat.gateResend")} {
		if !tt.HasText(want) {
			t.Fatalf("owed answer missing %q: %q", want, tt.Texts())
		}
	}
	if err := tt.Click(i18n.T("chat.gateResend")); err != nil {
		t.Fatalf("resend not clickable: %v", err)
	}
	call := waitCh(t, calls, "gate resend request")
	if call.op != "gate.resend" || call.args["gateId"] != "g-owed" {
		t.Fatalf("resend call = %+v", call)
	}
	fn := waitCh(t, posts, "gate resend result")
	fn()
}

func TestGateCardHeldHidesSkipAndShowsKept(t *testing.T) {
	app, m, posts, calls := gateTestModelWith(t, func(calls chan gateCall, op string, args any, out any) error {
		calls <- gateCall{op: op}
		if reply, ok := out.(*gateAnswerReply); ok {
			*reply = gateAnswerReply{Delivered: false}
		}
		return nil
	})
	app.Gates.Set([]bridge.GateRow{{
		ID: "g-1", TaskID: "t1", Held: true, Question: "Held question", Status: "open",
		Options: []bridge.GateOption{{Key: "a", Label: "Option A"}},
	}})
	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	tt.Frame()
	if tt.HasText(i18n.T("chat.gateSkip")) {
		t.Fatalf("held gate should not show skip: %q", tt.Texts())
	}
	if err := tt.Click("Option A"); err != nil {
		t.Fatalf("option not clickable: %v", err)
	}
	<-calls
	fn := waitCh(t, posts, "gate answer result")
	fn()
	if got := gateUiFor(m, "t1").notice.Peek(); got != i18n.T("chat.gateKept") {
		t.Fatalf("gate kept notice = %q", got)
	}
}

func drainGatePosts(t *testing.T, posts chan func(), st *gateUI) {
	t.Helper()
	deadline := time.After(2 * time.Second)
	for st.pending.Peek() != "" {
		select {
		case fn := <-posts:
			fn()
		case <-deadline:
			t.Fatalf("gate callback not delivered; pending=%q", st.pending.Peek())
		}
	}
}

func TestGateErrorStaysOnItsTaskWhenSwitching(t *testing.T) {
	app, m, posts, _ := gateTestModelWith(t, func(calls chan gateCall, op string, args any, out any) error {
		a, _ := args.(map[string]any)
		if op == "gate.answer" && a["gateId"] == "g-a" {
			return errors.New("boom A")
		}
		calls <- gateCall{op: op}
		if reply, ok := out.(*gateAnswerReply); ok {
			*reply = gateAnswerReply{Delivered: true}
		}
		return nil
	})
	app.Gates.Set([]bridge.GateRow{
		{ID: "g-a", TaskID: "t1", Question: "Question A", Status: "open",
			Options: []bridge.GateOption{{Key: "a", Label: "Alpha"}}},
		{ID: "g-b", TaskID: "t2", Question: "Question B", Status: "open",
			Options: []bridge.GateOption{{Key: "b", Label: "Beta"}}},
	})
	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	tt.Frame()
	if err := tt.Click("Alpha"); err != nil {
		t.Fatalf("alpha click: %v", err)
	}
	drainGatePosts(t, posts, gateUiFor(m, "t1"))
	tt.Frame()
	if !tt.HasText(fmt.Sprintf(i18n.T("chat.gateFailed"), "boom A")) {
		t.Fatalf("task A failure missing: %q", tt.Texts())
	}
	app.Selected.Set("t2")
	tt.Frame()
	if tt.HasText(fmt.Sprintf(i18n.T("chat.gateFailed"), "boom A")) {
		t.Fatalf("task A failure leaked into task B: %q", tt.Texts())
	}
	if !tt.HasText("Question B") {
		t.Fatalf("task B question missing: %q", tt.Texts())
	}
	app.Selected.Set("t1")
	tt.Frame()
	if !tt.HasText(fmt.Sprintf(i18n.T("chat.gateFailed"), "boom A")) {
		t.Fatalf("task A failure lost after returning: %q", tt.Texts())
	}
}

func TestGatePendingOnOneTaskDoesNotBlockAnother(t *testing.T) {
	releaseA := make(chan struct{})
	app, m, posts, calls := gateTestModelWith(t, func(calls chan gateCall, op string, args any, out any) error {
		if op != "gate.answer" {
			return nil
		}
		a, _ := args.(map[string]any)
		calls <- gateCall{op: op, args: a}
		if a["gateId"] == "g-a" {
			<-releaseA
			return nil
		}
		if reply, ok := out.(*gateAnswerReply); ok {
			*reply = gateAnswerReply{Delivered: true}
		}
		return nil
	})
	app.Gates.Set([]bridge.GateRow{
		{ID: "g-a", TaskID: "t1", Question: "Question A", Status: "open",
			Options: []bridge.GateOption{{Key: "a", Label: "Alpha"}}},
		{ID: "g-b", TaskID: "t2", Question: "Question B", Status: "open",
			Options: []bridge.GateOption{{Key: "b", Label: "Beta"}}},
	})
	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	tt.Frame()
	if err := tt.Click("Alpha"); err != nil {
		t.Fatalf("alpha click: %v", err)
	}
	<-calls
	app.Selected.Set("t2")
	tt.Frame()
	if err := tt.Click("Beta"); err != nil {
		t.Fatalf("beta blocked while task A pending: %v", err)
	}
	call := waitCh(t, calls, "task B answer")
	if call.args["gateId"] != "g-b" {
		t.Fatalf("task B call = %+v", call)
	}
	drainGatePosts(t, posts, gateUiFor(m, "t2"))
	close(releaseA)
	drainGatePosts(t, posts, gateUiFor(m, "t1"))
}

func TestGateIgnoresTabIDLikeWebAskStack(t *testing.T) {
	app, m, _, _ := gateTestModel(t)
	app.Gates.Set([]bridge.GateRow{{
		ID: "g-tab", TaskID: "t1", TabID: "tab-9", Question: "Other tab question", Status: "open",
		Options: []bridge.GateOption{{Key: "a", Label: "Alpha"}},
	}})
	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	tt.Frame()
	if !tt.HasText("Other tab question") {
		t.Fatalf("gate for another tab should still show by taskId: %q", tt.Texts())
	}
}
