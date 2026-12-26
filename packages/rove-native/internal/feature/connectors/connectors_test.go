package connectors

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func TestConnectorGroupingAndAliases(t *testing.T) {
	none := map[string]*bool{}
	groups := groupConnectors(allRows, none)
	if len(groups) != 2 || groups[0].ID != "start" || groups[1].ID != "more" {
		t.Fatalf("empty groups = %+v", groups)
	}
	if strings.Join(groups[0].Items, ",") != "github,phone,lark,weixin" || len(groups[1].Items) != 4 {
		t.Fatalf("empty group items = %+v", groups)
	}
	on := map[string]*bool{"github": new(true), "phone": new(true), "lark": new(false), "weixin": new(false)}
	groups = groupConnectors(allRows, on)
	if len(groups) != 3 || groups[0].ID != "connected" || groups[1].ID != "next" || groups[2].ID != "more" {
		t.Fatalf("connected groups = %+v", groups)
	}
	if len(groups[0].Items) != 2 || strings.Join(groups[1].Items, ",") != "lark,weixin" || len(groups[2].Items) != 4 {
		t.Fatalf("connected group items = %+v", groups)
	}
	on = map[string]*bool{"github": new(true), "phone": new(false), "lark": new(false), "weixin": new(false)}
	groups = groupConnectors(allRows, on)
	if groups[0].ID != "connected" || strings.Join(groups[1].Items, ",") != "phone,lark" {
		t.Fatalf("one connected groups = %+v", groups)
	}
	if firstConnector(map[string]*bool{"github": new(true), "phone": new(false)}) != "phone" {
		t.Fatal("firstConnector should pick phone after GitHub when phone is not paired")
	}
	if firstConnector(map[string]*bool{"github": new(true), "phone": new(true)}) != "github" {
		t.Fatal("firstConnector should keep github when phone paired")
	}
	for _, id := range allRows {
		if got := connectorOf(id); got != id {
			t.Fatalf("connectorOf(%q) = %q", id, got)
		}
	}
	if connectorOf("chat") != "lark" || connectorOf("nope") != "" {
		t.Fatalf("connectorOf aliases failed")
	}
}

func TestConnectorMarksAndChatHealth(t *testing.T) {
	gh := "/usr/bin/gh"
	acct := "octo"
	other := "other"
	if got := markOf(nil, "", ""); got != markLoading {
		t.Fatalf("nil probe = %q", got)
	}
	if got := markOf(&githubProbe{Reason: "offline"}, "", ""); got != markOffline {
		t.Fatalf("offline probe = %q", got)
	}
	if got := markOf(&githubProbe{Reason: "weird"}, "online", ""); got != markFailed {
		t.Fatalf("failed probe = %q", got)
	}
	if got := markOf(&githubProbe{Status: &githubStatus{Gh: &gh, Account: &acct}}, "offline", acct); got != markOffline {
		t.Fatalf("offline machine = %q", got)
	}
	if got := markOf(&githubProbe{Status: &githubStatus{Gh: &gh, Account: &acct}}, "mismatch", acct); got != markOutdated {
		t.Fatalf("mismatch machine = %q", got)
	}
	if got := markOf(&githubProbe{Status: &githubStatus{}}, "online", acct); got != markNoGh {
		t.Fatalf("no gh = %q", got)
	}
	if got := markOf(&githubProbe{Status: &githubStatus{Gh: &gh}}, "online", acct); got != markSignedOut {
		t.Fatalf("signed out = %q", got)
	}
	if got := markOf(&githubProbe{Status: &githubStatus{Gh: &gh, Account: &acct}}, "online", acct); got != markSame {
		t.Fatalf("same = %q", got)
	}
	if got := markOf(&githubProbe{Status: &githubStatus{Gh: &gh, Account: &other}}, "online", acct); got != markDifferent {
		t.Fatalf("different = %q", got)
	}
	row := &chatStatus{ID: "lark", Connected: true, Health: &chatHealthWire{State: "down", Fault: "network"}}
	stateKey, fixKey, down := chatHealth(row)
	if !down || stateKey != "connectors.chat.state.down" || fixKey != "connectors.chat.fix.network" {
		t.Fatalf("chatHealth = %q %q %v", stateKey, fixKey, down)
	}
	if _, _, down := chatHealth(&chatStatus{ID: "lark", Connected: false, Health: row.Health}); down {
		t.Fatal("disconnected row must not be down")
	}
	if rateText(2) != "2/s" || rateText(0.5) != "30/m" || rateText(0.001) != "3.6/h" {
		t.Fatalf("rateText = %q %q %q", rateText(2), rateText(0.5), rateText(0.001))
	}
}

type testBridge struct {
	mu      sync.Mutex
	ops     []string
	args    []map[string]any
	handler func(op string, args map[string]any) (any, error)
}

func (f *testBridge) do(_ context.Context, op string, args any, out any) error {
	raw, _ := json.Marshal(args)
	var argMap map[string]any
	_ = json.Unmarshal(raw, &argMap)
	f.mu.Lock()
	f.ops = append(f.ops, op)
	f.args = append(f.args, argMap)
	handler := f.handler
	f.mu.Unlock()
	res, err := handler(op, argMap)
	if err != nil {
		return err
	}
	if out == nil {
		return nil
	}
	b, err := json.Marshal(res)
	if err != nil {
		return err
	}
	return json.Unmarshal(b, out)
}

func (f *testBridge) calls(op string) []map[string]any {
	f.mu.Lock()
	defer f.mu.Unlock()
	var out []map[string]any
	for i, name := range f.ops {
		if name == op {
			out = append(out, f.args[i])
		}
	}
	return out
}

func (f *testBridge) count(op string) int {
	f.mu.Lock()
	defer f.mu.Unlock()
	n := 0
	for _, name := range f.ops {
		if name == op {
			n++
		}
	}
	return n
}

func (f *testBridge) reset() {
	f.mu.Lock()
	f.ops = nil
	f.args = nil
	f.mu.Unlock()
}

type testHarness struct {
	t     *testing.T
	app   *state.App
	m     *model
	fb    *testBridge
	posts chan func()
}

func newHarness(t *testing.T, handler func(op string, args map[string]any) (any, error)) *testHarness {
	t.Helper()
	i18n.Set("zh")
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	app.Conn.Set(state.Conn{Status: state.Open})
	t.Cleanup(app.Close)
	m := modelFor(app)
	fb := &testBridge{handler: handler}
	posts := make(chan func(), 512)
	m.request = fb.do
	m.post = func(fn func()) { posts <- fn }
	return &testHarness{t: t, app: app, m: m, fb: fb, posts: posts}
}

func (h *testHarness) pump(cond func() bool, what string) {
	h.t.Helper()
	deadline := time.After(3 * time.Second)
	for {
		if cond != nil && cond() {
			return
		}
		select {
		case fn := <-h.posts:
			fn()
		case <-time.After(5 * time.Millisecond):
		case <-deadline:
			h.t.Fatalf("timed out waiting for %s", what)
		}
	}
}

func (h *testHarness) settle() {
	h.t.Helper()
	deadline := time.After(150 * time.Millisecond)
	for {
		select {
		case fn := <-h.posts:
			fn()
		case <-time.After(15 * time.Millisecond):
			return
		case <-deadline:
			return
		}
	}
}

func defaultConnectorHandler(op string, args map[string]any) (any, error) {
	switch op {
	case "github.status":
		if _, ok := args["machine"]; ok {
			return map[string]any{"status": map[string]any{
				"git": "/usr/bin/git", "gh": "/usr/bin/gh", "account": "other",
				"protocol": "https", "ssh": map[string]any{"ok": false},
			}}, nil
		}
		return map[string]any{"status": map[string]any{
			"git": "/usr/bin/git", "gh": "/usr/bin/gh", "account": "octo",
			"protocol": "https", "ssh": map[string]any{"ok": true, "user": "octo", "detail": "ed25519"},
		}}, nil
	case "phone.pair":
		return map[string]any{"code": "ABCD1234", "link": "https://relay.example/#code=ABCD1234", "device": "phone-test", "server": "https://relay.example"}, nil
	case "phone.list":
		return map[string]any{"pushed": false, "phones": []map[string]any{
			{"device": "pixel-1", "pairedAt": "2026-12-01T10:00:00Z", "lastSeenAt": "2026-12-26T10:00:00Z", "userAgent": "Android", "connected": true},
		}}, nil
	case "phone.forget":
		return map[string]any{"forgotten": true}, nil
	case "connectors.chat":
		return map[string]any{"connectors": []map[string]any{
			{"id": "lark", "connected": true, "connectable": true, "account": "bot@example", "botTaskId": "bot-1", "botName": "Scout", "health": map[string]any{"state": "receiving"}, "allow": []string{"ou_a"}, "tone": "warm", "since": "2026-11-01T00:00:00Z"},
			{"id": "weixin", "connected": false, "connectable": false},
		}}, nil
	case "connectors.chatConnect":
		return map[string]any{"ok": true}, nil
	case "connectors.chatDisconnect":
		return map[string]any{"removed": true}, nil
	case "connectors.chatUpdate":
		return map[string]any{}, nil
	case "e2b.status":
		return map[string]any{"key": "saved", "github": true}, nil
	case "e2b.connect":
		return map[string]any{"key": "saved", "github": nil}, nil
	case "e2b.github":
		return map[string]any{"key": "saved", "github": args["allow"]}, nil
	case "e2b.disconnect":
		return map[string]any{"key": nil, "github": false}, nil
	case "machines.list":
		return map[string]any{"machines": []map[string]any{
			{"alias": "build", "hostLabel": "Build server", "state": "online", "version": "1.0.0"},
			{"alias": "offline-box", "hostLabel": "Offline box", "state": "offline"},
		}}, nil
	case "github.login", "github.logout", "github.sync":
		return map[string]any{"ok": true, "result": map[string]any{}}, nil
	case "inbox.status":
		return map[string]any{
			"address": map[string]any{"url": "https://inbox.example/x", "recipient": "age1testkey", "server": "https://inbox.example"},
			"tokens": []map[string]any{
				{"id": "build", "name": "Build monitor", "rate": 2, "burst": 5, "daily": 100, "pending": false, "noToken": false,
					"lastUsedAt": "2026-12-26T10:00:00Z", "last24h": map[string]any{"accepted": 2, "rejected": 1},
					"recent": []map[string]any{{"at": "2026-12-26T10:00:00Z", "accepted": true, "reason": "sent_to_bot"}}},
				{"id": "waiting", "name": "Waiting", "rate": 0.5, "burst": 2, "pending": true, "noToken": true, "agent": true},
			},
		}, nil
	case "inbox.rotate":
		return map[string]any{"url": "https://inbox.example/new", "recipient": "age1new"}, nil
	case "inbox.tokenAdd":
		return map[string]any{"id": "created", "name": args["name"], "token": "tok-created", "url": "https://inbox.example/x", "recipient": "age1testkey", "command": "", "prompt": ""}, nil
	case "inbox.tokenIssue":
		return map[string]any{"id": args["id"], "name": "Build monitor", "token": "tok-issued", "url": "https://inbox.example/x", "recipient": "age1testkey", "command": "", "prompt": ""}, nil
	case "inbox.tokenRevoke":
		return map[string]any{"revoked": true}, nil
	case "inbox.tokenWebhook":
		mode := args["mode"]
		if mode == nil {
			mode = "github"
		}
		return map[string]any{"id": args["id"], "name": "Build monitor", "webhook": map[string]any{"mode": mode, "since": "2026-12-26T00:00:00Z"}, "webhookUrl": "https://inbox.example/hook", "webhookSecret": "sec-test"}, nil
	case "mcp.status":
		return map[string]any{"enabled": true, "running": true, "host": "127.0.0.1", "configuredPort": 7879, "port": 7879, "endpointUrl": "http://127.0.0.1:7879/mcp", "mode": "standard", "tokenConfigured": true}, nil
	case "mcp.configure":
		return map[string]any{"enabled": args["enabled"] == true, "running": args["enabled"] == true, "host": "127.0.0.1", "configuredPort": 7879, "port": 7879, "endpointUrl": "http://127.0.0.1:7879/mcp", "mode": args["mode"], "tokenConfigured": true}, nil
	case "mcp.token", "mcp.rotateToken":
		return map[string]any{"token": "mcp-token-test", "endpointUrl": "http://127.0.0.1:7879/mcp"}, nil
	}
	return map[string]any{}, nil
}

func TestConnectorLoadsStatusesAndRenders(t *testing.T) {
	h := newHarness(t, defaultConnectorHandler)
	h.m.mount()
	h.pump(func() bool {
		return h.m.Placed.Peek() && h.m.Selected.Peek() == "github" && h.m.Machines.Peek().Loaded == false
	}, "statuses loaded")
	on := h.m.onMap()
	if on["github"] == nil || !*on["github"] || on["phone"] == nil || !*on["phone"] || on["lark"] == nil || !*on["lark"] || on["weixin"] == nil || *on["weixin"] {
		t.Fatalf("status map = %+v", on)
	}
	if on["e2b"] == nil || !*on["e2b"] {
		t.Fatalf("e2b status = %+v", on["e2b"])
	}
	if got := h.m.shown(); got != "github" {
		t.Fatalf("default shown = %q", got)
	}
	if label := h.m.rowLabel("github"); label.Text != "@octo" {
		t.Fatalf("github label = %+v", label)
	}
	if label := h.m.rowLabel("phone"); label.Text != "已配对 1 台" {
		t.Fatalf("phone label = %+v", label)
	}
	if label := h.m.rowLabel("lark"); label.Text != "Scout" || label.Warn {
		t.Fatalf("lark label = %+v", label)
	}
	if label := h.m.rowLabel("weixin"); label.Text != "" {
		t.Fatalf("weixin label = %+v", label)
	}
	tt := ui.NewTester(func() { View(h.app, &feature.Registry{}) }, 1180, 820)
	h.pump(func() bool { return len(h.posts) == 0 }, "mount reload")
	h.settle()
	tt.Frame()
	for _, want := range []string{"连接器", "GitHub", "其他设备", "已设置", "更多连接", "@octo"} {
		if !tt.HasText(want) {
			t.Fatalf("page missing %q; texts = %v", want, tt.Texts())
		}
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Fatalf("untracked reads: %v", u)
	}

	h.m.takeFocus("chat")
	if h.m.Selected.Peek() != "lark" {
		t.Fatalf("focus chat selected %q", h.m.Selected.Peek())
	}
	h.pump(func() bool { return h.m.Chats.Peek().Loaded }, "chat reload")
	h.settle()
	tt.Frame()
	for _, want := range []string{"飞书", "bot@example", "Scout", "ou_a", "warm"} {
		if !tt.HasText(want) {
			t.Fatalf("chat detail missing %q; texts = %v", want, tt.Texts())
		}
	}

	h.m.selectConnector("phone")
	h.pump(func() bool { return h.m.Phones.Peek().Loaded }, "phone reload")
	h.settle()
	tt.Frame()
	for _, want := range []string{"其他设备", "显示配对码", "pixel-1", "当前在线"} {
		if !tt.HasText(want) {
			t.Fatalf("phone detail missing %q; texts = %v", want, tt.Texts())
		}
	}
	h.m.phoneShowPair()
	h.pump(func() bool { return h.m.Phones.Peek().Pairing != nil }, "pairing code")
	if h.m.Phones.Peek().QR == nil {
		t.Fatal("pairing QR bitmap was not built")
	}
	h.settle()
	tt.Frame()
	for _, want := range []string{"ABCD-1234", "复制配对码", "复制链接"} {
		if !tt.HasText(want) {
			t.Fatalf("pairing panel missing %q; texts = %v", want, tt.Texts())
		}
	}
	if tt.HasText("ABCD1234") {
		t.Fatal("unformatted pairing code should not be drawn")
	}

	h.m.selectConnector("e2b")
	h.pump(func() bool { return h.m.E2B.Peek().Loaded }, "e2b reload")
	h.settle()
	tt.Frame()
	if !tt.HasText("key 存在 Rove 里") {
		t.Fatalf("e2b source missing; texts = %v", tt.Texts())
	}

	h.m.selectConnector("machines")
	h.pump(func() bool { return h.m.Machines.Peek().Loaded && len(h.m.Machines.Peek().Probes) == 1 }, "machines probes")
	h.settle()
	tt.Frame()
	for _, want := range []string{"Build server", "Offline box", "这台电脑", "离线", "⚠ @other"} {
		if !tt.HasText(want) {
			t.Fatalf("machines detail missing %q; texts = %v", want, tt.Texts())
		}
	}

	h.m.selectConnector("inbox")
	h.pump(func() bool { return h.m.Inbox.Peek().Loaded }, "inbox load")
	h.settle()
	tt.Frame()
	for _, want := range []string{"Webhooks", "https://inbox.example/x", "Build monitor", "已交给它的会话", "Webhook", "开启"} {
		if !tt.HasText(want) {
			t.Fatalf("inbox detail missing %q; texts = %v", want, tt.Texts())
		}
	}

	h.m.selectConnector("mcp")
	h.pump(func() bool { return h.m.MCP.Peek().Loaded }, "mcp load")
	h.settle()
	tt.Frame()
	for _, want := range []string{"本地 MCP 服务", "监听中", "http://127.0.0.1:7879/mcp", "标准（拦截破坏性操作）"} {
		if !tt.HasText(want) {
			t.Fatalf("mcp detail missing %q; texts = %v", want, tt.Texts())
		}
	}
	if tt.HasText("mcp-token-test") {
		t.Fatal("MCP token must start hidden")
	}
	h.m.mcpFetchToken()
	h.pump(func() bool { return h.m.MCP.Peek().Token == "mcp-token-test" }, "mcp token reveal")
	h.settle()
	tt.Frame()
	if !tt.HasText("mcp-token-test") {
		t.Fatalf("revealed MCP token missing; texts = %v", tt.Texts())
	}
}

func TestConnectorOpenFocusContract(t *testing.T) {
	h := newHarness(t, defaultConnectorHandler)
	feature.OpenConnectors(h.app, "inbox")
	if h.app.Page.Peek() != "connectors" || h.app.ConnectorFocus.Peek() != "inbox" {
		t.Fatalf("OpenConnectors = page %q focus %q", h.app.Page.Peek(), h.app.ConnectorFocus.Peek())
	}
	tt := ui.NewTester(func() { View(h.app, &feature.Registry{}) }, 1000, 760)
	h.pump(func() bool { return h.m.Selected.Peek() == "inbox" && h.app.ConnectorFocus.Peek() == "" }, "focus handled")
	h.pump(func() bool { return h.m.Inbox.Peek().Loaded }, "inbox loaded")
	h.settle()
	tt.Frame()
	if !tt.HasText("连接器") {
		t.Fatalf("connectors page did not render: %v", tt.Texts())
	}
	h.app.ConnectorFocus.Set("weixin")
	tt.Frame()
	h.pump(func() bool { return h.m.Selected.Peek() == "weixin" }, "second focus")
	tt.Frame()
	if h.m.Selected.Peek() != "weixin" {
		t.Fatalf("second focus selected %q", h.m.Selected.Peek())
	}
	tt.Advance(1600 * time.Millisecond)
	if h.m.Flash.Peek() != "weixin" {
		t.Fatalf("flash = %q, want weixin", h.m.Flash.Peek())
	}
	tt.Advance(1900 * time.Millisecond)
	if h.m.Flash.Peek() != "" {
		t.Fatalf("flash did not clear: %q", h.m.Flash.Peek())
	}
}

func TestConnectorActionsCallBridge(t *testing.T) {
	h := newHarness(t, defaultConnectorHandler)
	h.m.mount()
	h.pump(func() bool { return h.m.Placed.Peek() && h.m.Selected.Peek() == "github" }, "initial statuses")
	h.settle()

	h.m.githubLogin()
	h.pump(func() bool { return len(h.fb.calls("github.login")) == 1 && !h.m.Github.Peek().Busy }, "github login")
	if h.m.Github.Peek().Error != "" {
		t.Fatalf("github login error = %q", h.m.Github.Peek().Error)
	}
	h.m.githubCancel()
	h.pump(func() bool { return len(h.fb.calls("github.login")) == 2 && !h.m.Github.Peek().Busy }, "github cancel")
	if h.fb.calls("github.login")[1]["cancel"] != true {
		t.Fatalf("github cancel args = %+v", h.fb.calls("github.login")[1])
	}
	h.m.githubLogout()
	h.pump(func() bool { return len(h.fb.calls("github.logout")) == 1 && !h.m.Github.Peek().Busy }, "github logout")

	h.m.selectConnector("machines")
	h.pump(func() bool { return h.m.Machines.Peek().Loaded && len(h.m.Machines.Peek().Probes) == 1 }, "machines load")
	h.settle()
	h.m.machineSync("build")
	h.pump(func() bool { return len(h.fb.calls("github.sync")) == 1 && h.m.Machines.Peek().Busy == "" }, "machine sync")
	if h.fb.calls("github.sync")[0]["machine"] != "build" {
		t.Fatalf("sync args = %+v", h.fb.calls("github.sync")[0])
	}
	h.m.machineLogin("offline-box")
	h.pump(func() bool { return len(h.fb.calls("github.login")) >= 3 && h.m.Machines.Peek().Busy == "" }, "machine login")
	var machineLogin map[string]any
	for _, call := range h.fb.calls("github.login") {
		if call["machine"] == "offline-box" {
			machineLogin = call
		}
	}
	if machineLogin == nil {
		t.Fatalf("machine login args missing: %+v", h.fb.calls("github.login"))
	}
	h.m.machineCancel("offline-box")
	h.pump(func() bool { return len(h.fb.calls("github.login")) >= 4 }, "machine cancel")
	last := h.fb.calls("github.login")[len(h.fb.calls("github.login"))-1]
	if last["machine"] != "offline-box" || last["cancel"] != true {
		t.Fatalf("machine cancel args = %+v", last)
	}

	h.m.selectConnector("phone")
	h.pump(func() bool { return h.m.Phones.Peek().Loaded }, "phone load")
	h.settle()
	h.m.phoneShowPair()
	h.pump(func() bool { return h.m.Phones.Peek().Pairing != nil }, "phone pair")
	if h.fb.calls("phone.pair") == nil {
		t.Fatal("phone.pair not called")
	}
	h.m.phoneForget("pixel-1")
	h.pump(func() bool { return len(h.fb.calls("phone.forget")) == 1 }, "phone forget")
	if h.fb.calls("phone.forget")[0]["device"] != "pixel-1" {
		t.Fatalf("forget args = %+v", h.fb.calls("phone.forget")[0])
	}

	h.m.selectConnector("lark")
	h.pump(func() bool { return h.m.Chats.Peek().Loaded }, "chat load")
	h.settle()
	h.m.chatUpdate("lark", map[string]any{"tone": "cool"})
	h.pump(func() bool { return len(h.fb.calls("connectors.chatUpdate")) == 1 && h.m.Chats.Peek().BusyID == "" }, "chat tone")
	if h.fb.calls("connectors.chatUpdate")[0]["tone"] != "cool" {
		t.Fatalf("chat update args = %+v", h.fb.calls("connectors.chatUpdate")[0])
	}
	h.m.chatAddAllow("lark", " ou_b ")
	h.pump(func() bool { return len(h.fb.calls("connectors.chatUpdate")) == 2 && h.m.Chats.Peek().BusyID == "" }, "chat allow")
	if got := h.fb.calls("connectors.chatUpdate")[1]["allow"]; len(got.([]any)) != 2 {
		t.Fatalf("allow args = %+v", h.fb.calls("connectors.chatUpdate")[1])
	}
	h.m.chatRemoveAllow("lark", "ou_a")
	h.pump(func() bool {
		return len(h.fb.calls("connectors.chatUpdate")) == 3 && h.m.Chats.Peek().BusyID == ""
	}, "chat remove allow")
	h.m.chatDisconnect("lark")
	h.pump(func() bool { return len(h.fb.calls("connectors.chatDisconnect")) == 1 && h.m.Chats.Peek().BusyID == "" }, "chat disconnect")
	if h.fb.calls("connectors.chatDisconnect")[0]["id"] != "lark" {
		t.Fatalf("disconnect args = %+v", h.fb.calls("connectors.chatDisconnect")[0])
	}
	h.m.chatConnect("weixin")
	h.pump(func() bool { return len(h.fb.calls("connectors.chatConnect")) == 1 && h.m.Chats.Peek().BusyID == "" }, "chat connect")
	if h.fb.calls("connectors.chatConnect")[0]["id"] != "weixin" {
		t.Fatalf("connect args = %+v", h.fb.calls("connectors.chatConnect")[0])
	}

	h.m.selectConnector("e2b")
	h.pump(func() bool { return h.m.E2B.Peek().Loaded }, "e2b load")
	h.settle()
	h.m.E2BKey.Set("sk-test-key")
	h.m.e2bConnect()
	h.pump(func() bool { return len(h.fb.calls("e2b.connect")) == 1 && !h.m.E2B.Peek().Busy }, "e2b connect")
	if h.fb.calls("e2b.connect")[0]["apiKey"] != "sk-test-key" {
		t.Fatalf("e2b connect args = %+v", h.fb.calls("e2b.connect")[0])
	}
	if h.m.E2BKey.Peek() != "" {
		t.Fatal("E2B key should clear after success")
	}
	h.m.e2bGithub(false)
	h.pump(func() bool { return len(h.fb.calls("e2b.github")) == 1 && !h.m.E2B.Peek().Busy }, "e2b github")
	if h.m.E2B.Peek().Status.Github == nil || *h.m.E2B.Peek().Status.Github {
		t.Fatalf("e2b github status = %+v", h.m.E2B.Peek().Status)
	}
	h.m.e2bDisconnect()
	h.pump(func() bool { return len(h.fb.calls("e2b.disconnect")) == 1 && !h.m.E2B.Peek().Busy }, "e2b disconnect")

	h.m.selectConnector("inbox")
	h.pump(func() bool { return h.m.Inbox.Peek().Loaded }, "inbox load")
	h.settle()
	h.m.InboxNewName.Set("Build")
	h.m.InboxNewAgent.Set(true)
	h.m.inboxCreate()
	h.pump(func() bool {
		return len(h.fb.calls("inbox.tokenAdd")) == 1 && h.m.InboxSecret.Peek() != nil && !h.m.Inbox.Peek().Busy
	}, "inbox create")
	if h.fb.calls("inbox.tokenAdd")[0]["name"] != "Build" || h.fb.calls("inbox.tokenAdd")[0]["agent"] != true {
		t.Fatalf("tokenAdd args = %+v", h.fb.calls("inbox.tokenAdd")[0])
	}
	h.m.inboxIssue("build")
	h.pump(func() bool { return len(h.fb.calls("inbox.tokenIssue")) == 1 && !h.m.Inbox.Peek().Busy }, "inbox issue")
	h.m.inboxIssue("waiting")
	h.pump(func() bool { return len(h.fb.calls("inbox.tokenIssue")) == 2 && !h.m.Inbox.Peek().Busy }, "pending issue")
	if h.fb.calls("inbox.tokenIssue")[1]["pending"] != true {
		t.Fatalf("pending issue args = %+v", h.fb.calls("inbox.tokenIssue")[1])
	}
	h.m.inboxRevoke("build")
	h.pump(func() bool { return len(h.fb.calls("inbox.tokenRevoke")) == 1 && !h.m.Inbox.Peek().Busy }, "inbox revoke")
	h.m.inboxRotate()
	h.pump(func() bool { return len(h.fb.calls("inbox.rotate")) == 1 && !h.m.Inbox.Peek().Busy }, "inbox rotate")
	h.m.inboxHook("build", "on", "json")
	h.pump(func() bool {
		return len(h.fb.calls("inbox.tokenWebhook")) == 1 && h.m.InboxHookMade.Peek() != nil && !h.m.Inbox.Peek().Busy
	}, "inbox hook on")
	if h.fb.calls("inbox.tokenWebhook")[0]["mode"] != "json" || h.fb.calls("inbox.tokenWebhook")[0]["op"] != "on" {
		t.Fatalf("tokenWebhook args = %+v", h.fb.calls("inbox.tokenWebhook")[0])
	}
	h.m.inboxHook("build", "off", "")
	h.pump(func() bool { return len(h.fb.calls("inbox.tokenWebhook")) == 2 && !h.m.Inbox.Peek().Busy }, "inbox hook off")

	h.m.selectConnector("mcp")
	h.pump(func() bool { return h.m.MCP.Peek().Loaded }, "mcp load")
	h.settle()
	h.m.mcpConfigure(map[string]any{"mode": "readonly"})
	h.pump(func() bool { return len(h.fb.calls("mcp.configure")) == 1 && !h.m.MCP.Peek().Busy }, "mcp configure")
	if h.fb.calls("mcp.configure")[0]["mode"] != "readonly" {
		t.Fatalf("mcp configure args = %+v", h.fb.calls("mcp.configure")[0])
	}
	h.m.mcpFetchToken()
	h.pump(func() bool { return h.m.MCP.Peek().Token == "mcp-token-test" }, "mcp token")
	h.m.mcpRotateToken()
	h.pump(func() bool { return len(h.fb.calls("mcp.rotateToken")) == 1 && !h.m.MCP.Peek().Busy }, "mcp rotate")
	h.m.mcpHideToken()
	if h.m.MCP.Peek().Token != "" {
		t.Fatal("mcp hide token failed")
	}
}

func TestConnectorErrorsOfflineAndHandoff(t *testing.T) {
	h := newHarness(t, func(op string, args map[string]any) (any, error) {
		switch op {
		case "e2b.status":
			return nil, errors.New("boom")
		case "e2b.connect":
			return nil, errors.New("bad key")
		case "connectors.chatConnect":
			return map[string]any{"ok": false, "message": "rove lark connect"}, nil
		case "github.login":
			return map[string]any{"ok": false, "reason": "denied", "message": "denied there"}, nil
		case "phone.pair":
			return nil, errors.New("no relay")
		}
		return defaultConnectorHandler(op, args)
	})
	h.m.mount()
	h.pump(func() bool { return h.m.Placed.Peek() }, "initial loads")
	h.settle()
	if h.m.E2B.Peek().Err != "boom" {
		t.Fatalf("e2b load error = %q", h.m.E2B.Peek().Err)
	}
	h.m.selectConnector("e2b")
	h.pump(func() bool { return h.m.E2B.Peek().Loaded }, "e2b reload")
	h.settle()
	h.m.E2BKey.Set("sk-bad")
	h.m.e2bConnect()
	h.pump(func() bool { return !h.m.E2B.Peek().Busy && h.m.E2B.Peek().Error == "bad key" }, "e2b connect error")
	if h.m.E2BKey.Peek() != "sk-bad" {
		t.Fatal("E2B key should stay after a failed connect")
	}
	h.m.githubLogin()
	h.pump(func() bool { return !h.m.Github.Peek().Busy && h.m.Github.Peek().Error != "" }, "github login failure")
	if !strings.Contains(h.m.Github.Peek().Error, "denied there") {
		t.Fatalf("github login error = %q", h.m.Github.Peek().Error)
	}
	h.m.chatConnect("weixin")
	h.pump(func() bool { return h.m.Chats.Peek().Notice == "rove lark connect" && h.m.Chats.Peek().BusyID == "" }, "chat connect notice")
	h.m.phoneShowPair()
	h.pump(func() bool { return !h.m.Phones.Peek().Busy && strings.Contains(h.m.Phones.Peek().Error, "no relay") }, "phone pair failure")
	if h.m.Phones.Peek().Open {
		t.Fatal("pair panel should close after failure")
	}

	h.app.Conn.Set(state.Conn{Status: state.Retrying, Failures: 1})
	h.app.Tasks.Set([]bridge.TaskRow{
		{ID: "bot-1", Label: "Scout", Connector: "bot"},
		{ID: "bot-2", Label: "Alfred", Connector: "bot"},
	})
	h.m.takeFocus("lark")
	h.pump(func() bool { return h.m.Chats.Peek().Loaded }, "chat reload")
	h.settle()
	h.m.chatSetBot("lark", "bot-2")
	if confirm := h.m.BotConfirm.Peek(); confirm == nil || confirm.Release || confirm.ToTask != "bot-2" {
		t.Fatalf("bot handoff confirm = %+v", confirm)
	}
	h.m.chatMove("lark", "bot-2", "Alfred", "飞书", false)
	h.pump(func() bool { return len(h.fb.calls("connectors.chatUpdate")) == 1 }, "bot handoff")
	if h.fb.calls("connectors.chatUpdate")[0]["botTaskId"] != "bot-2" {
		t.Fatalf("bot handoff args = %+v", h.fb.calls("connectors.chatUpdate")[0])
	}
	h.m.chatSetBot("lark", "")
	if confirm := h.m.BotConfirm.Peek(); confirm == nil || !confirm.Release {
		t.Fatalf("bot release confirm = %+v", confirm)
	}
	h.m.chatMove("lark", "", "", "飞书", true)
	h.pump(func() bool { return len(h.fb.calls("connectors.chatUpdate")) == 2 }, "bot release")
	if v, ok := h.fb.calls("connectors.chatUpdate")[1]["botTaskId"]; !ok || v != nil {
		t.Fatalf("bot release args = %+v", h.fb.calls("connectors.chatUpdate")[1])
	}
}

func TestConnectorPollStopsWhenHidden(t *testing.T) {
	h := newHarness(t, defaultConnectorHandler)
	shown := ui.NewSignal(true)
	tt := ui.NewTester(func() {
		ui.Show(shown.Get, func() { View(h.app, &feature.Registry{}) })
	}, 1100, 780)
	h.pump(func() bool { return h.m.Placed.Peek() }, "initial loads")
	h.settle()
	h.m.selectConnector("phone")
	h.pump(func() bool { return h.m.Phones.Peek().Loaded }, "phone loaded")
	h.settle()
	tt.Frame()
	h.settle()
	tt.Frame()
	before := h.fb.count("phone.list")
	tt.Advance(5500 * time.Millisecond)
	h.settle()
	tt.Frame()
	h.settle()
	if h.fb.count("phone.list") <= before {
		t.Fatal("visible phone detail should poll phone.list")
	}
	shown.Set(false)
	tt.Frame()
	h.settle()
	tt.Frame()
	hidden := h.fb.count("phone.list")
	tt.Advance(12000 * time.Millisecond)
	h.settle()
	tt.Frame()
	h.settle()
	if h.fb.count("phone.list") != hidden {
		t.Fatalf("hidden page kept polling: before %d after %d", hidden, h.fb.count("phone.list"))
	}
}
