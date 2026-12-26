package chat

import (
	"testing"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func gateTestModel(t *testing.T) (*state.App, *Model, chan func(), chan gateCall) {
	t.Helper()
	i18n.Set("zh")
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.Select("t1")
	calls := make(chan gateCall, 4)
	blockSubscribe(t, m, func(op string, args any, out any) bool {
		if op != "gate.answer" && op != "gate.skip" {
			return false
		}
		call := gateCall{op: op}
		if a, ok := args.(map[string]any); ok {
			call.args = a
		}
		if reply, ok := out.(*gateAnswerReply); ok {
			*reply = gateAnswerReply{Delivered: true}
		}
		calls <- call
		return true
	})
	posts := make(chan func(), 8)
	m.post = func(fn func()) { posts <- fn }
	m.applyRead(historyOf())
	app.Conn.Set(state.Conn{Status: state.Open})
	return app, m, posts, calls
}

type gateCall struct {
	op   string
	args map[string]any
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
	if m.GatePending.Peek() != "" || m.GateErr.Peek() != "" {
		t.Fatalf("gate state after answer pending=%q err=%q", m.GatePending.Peek(), m.GateErr.Peek())
	}
}

func TestGateCardSkipSendsGroupGateIDs(t *testing.T) {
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
		t.Fatalf("only one group card should show: %q", tt.Texts())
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
	fn := waitCh(t, posts, "gate skip result")
	fn()
	if m.GatePending.Peek() != "" {
		t.Fatalf("gate pending after skip = %q", m.GatePending.Peek())
	}
}

func TestGateCardHeldHidesSkipAndShowsFailure(t *testing.T) {
	app, m, posts, calls := gateTestModel(t)
	blockSubscribe(t, m, func(op string, args any, out any) bool {
		if op != "gate.answer" {
			return false
		}
		calls <- gateCall{op: op}
		if reply, ok := out.(*gateAnswerReply); ok {
			*reply = gateAnswerReply{Delivered: false}
		}
		return true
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
	if got := m.GateNotice.Peek(); got != i18n.T("chat.gateKept") {
		t.Fatalf("gate kept notice = %q", got)
	}
}
