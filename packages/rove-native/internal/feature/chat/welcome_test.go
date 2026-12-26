package chat

import (
	"context"
	"encoding/json"
	"runtime"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func fillJSON(out any, value any) error {
	raw, err := json.Marshal(value)
	if err != nil {
		return err
	}
	return json.Unmarshal(raw, out)
}

func waitText(t *testing.T, tt *ui.Tester, want string) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		tt.Frame()
		if tt.HasText(want) {
			return
		}
		runtime.Gosched()
	}
	t.Fatalf("missing text %q; texts=%v", want, tt.Texts())
}

func TestWelcomeEmptyHomeRendersEnvAndNavigation(t *testing.T) {
	i18n.Set("zh")
	old := welcomeRequest
	t.Cleanup(func() { welcomeRequest = old })
	welcomeRequest = func(app *state.App, ctx context.Context, op string, args any, out any) error {
		switch op {
		case "welcome.env":
			return fillJSON(out, map[string]any{
				"engines":   []map[string]any{{"id": "claude", "name": "Claude"}},
				"signedOut": []map[string]any{{"id": "codex", "name": "Codex", "signIn": "codex login"}},
				"git":       true,
				"start":     map[string]any{"repo": "/work/app", "label": "app", "baseRef": "main", "engine": "claude"},
			})
		case "github.status":
			return fillJSON(out, map[string]any{"status": map[string]any{"account": "me"}})
		case "phone.list":
			return fillJSON(out, map[string]any{"phones": []any{}})
		case "connectors.chat":
			return fillJSON(out, map[string]any{"connectors": []map[string]any{{"connected": true}}})
		case "e2b.status":
			return fillJSON(out, map[string]any{"key": nil})
		}
		return nil
	}
	t.Setenv("ROVE_NATIVE_STATE_DIR", "")
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	tt := ui.NewTester(func() {
		app.Attach(ui.Current())
		emptyState(app)
	}, 900, 720)
	waitText(t, tt, "已安装 agent：Claude, Codex")
	for _, want := range []string{
		i18n.T("welcome.title"),
		i18n.T("welcome.body"),
		i18n.T("welcome.start"),
		"已登录：Claude",
		i18n.T("welcome.optional"),
		i18n.T("welcome.github"),
		i18n.T("welcome.phone"),
		i18n.T("welcome.chat"),
		i18n.T("welcome.e2b"),
	} {
		if !tt.HasText(want) {
			t.Fatalf("missing %q; texts=%v", want, tt.Texts())
		}
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Fatalf("untracked reads: %v", u)
	}
	if err := tt.Click(i18n.T("welcome.start")); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if app.Page.Peek() != "new-session" {
		t.Fatalf("start page = %q", app.Page.Peek())
	}
	app.Page.Set("")
	tt.Frame()
	waitText(t, tt, i18n.T("welcome.github"))
	if err := tt.Click(i18n.T("welcome.github")); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if app.Page.Peek() != "connectors" || app.ConnectorFocus.Peek() != "github" {
		t.Fatalf("connector navigation page=%q focus=%q", app.Page.Peek(), app.ConnectorFocus.Peek())
	}
}

func TestEmptyStateShowsSelectHintWhenTasksExist(t *testing.T) {
	i18n.Set("zh")
	t.Setenv("ROVE_NATIVE_STATE_DIR", "")
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Label: "One"}})
	tt := ui.NewTester(func() {
		app.Attach(ui.Current())
		emptyState(app)
	}, 600, 400)
	tt.Frame()
	if !tt.HasText(i18n.T("sessions.selectOne")) || tt.HasText(i18n.T("welcome.title")) {
		t.Fatalf("texts=%v", tt.Texts())
	}
}
