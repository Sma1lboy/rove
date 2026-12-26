package browser

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/state"
)

func ipcMethod(t *testing.T, m *manager, method string, params map[string]any) map[string]any {
	t.Helper()
	req := map[string]any{"id": "req-1", "method": method, "params": params}
	data, err := json.Marshal(req)
	if err != nil {
		t.Fatal(err)
	}
	return ipcRaw(t, m, string(data))
}

func ipcRaw(t *testing.T, m *manager, line string) map[string]any {
	t.Helper()
	s := &ipcServer{m: m}
	resp := s.handleLine(context.Background(), line)
	data, err := json.Marshal(resp)
	if err != nil {
		t.Fatal(err)
	}
	var out map[string]any
	if err := json.Unmarshal(data, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func ipcErr(t *testing.T, resp map[string]any) (string, string) {
	t.Helper()
	if resp["ok"] == true {
		t.Fatalf("expected error response, got %v", resp)
	}
	e, _ := resp["error"].(map[string]any)
	code, _ := e["code"].(string)
	msg, _ := e["message"].(string)
	return code, msg
}

func ipcResult(t *testing.T, resp map[string]any) map[string]any {
	t.Helper()
	if resp["ok"] != true {
		t.Fatalf("expected ok response, got %v", resp)
	}
	r, _ := resp["result"].(map[string]any)
	if r == nil {
		t.Fatalf("result is not an object: %v", resp["result"])
	}
	return r
}

func TestBatchSnapshotBuildAndFormat(t *testing.T) {
	one, two, three := 1, 2, 3
	raw := []rawSnapNode{
		{ID: &one, Role: "heading", Name: "Hello", Depth: 0, Level: func() *int { v := 1; return &v }()},
		{ID: nil, Role: "StaticText", Name: "Hello", Depth: 1},
		{ID: &two, Role: "textbox", Name: "Name", Value: "Ann", Depth: 1, Interactive: true, Focused: true, Required: true},
		{ID: &three, Role: "checkbox", Name: "Agree", Depth: 1, Interactive: true, Checked: "mixed", Disabled: true, Selected: true},
		{ID: nil, Role: "option", Name: "Pick", Depth: 12, Interactive: true, Expanded: func() *bool { v := false; return &v }()},
	}
	res, refs := buildSnapshot("t1", false, "", raw, 9, true)
	if res.Count != 5 || res.TotalNodes != 9 || !res.Truncated {
		t.Fatalf("snapshot counts = %+v", res)
	}
	if res.Nodes[1].Value != "" {
		t.Fatalf("value equal to name should be dropped: %+v", res.Nodes[1])
	}
	if len(refs) != 3 || refs["@e1"] != 1 || refs["@e3"] != 2 || refs["@e4"] != 3 {
		t.Fatalf("refs = %v", refs)
	}
	if _, ok := refs["@e2"]; ok {
		t.Fatalf("StaticText should not be actionable: %v", refs)
	}
	wantLines := []string{
		`@e1 [heading] "Hello" level=1`,
		`  @e2 [StaticText] "Hello"`,
		`  @e3 [textbox] "Name" value="Ann" focused required`,
		`  @e4 [checkbox] "Agree" checked=mixed disabled selected`,
		strings.Repeat("  ", 10) + `@e5 [option] "Pick" collapsed`,
	}
	if res.Text != strings.Join(wantLines, "\n") {
		t.Fatalf("snapshot text:\n%s\nwant:\n%s", res.Text, strings.Join(wantLines, "\n"))
	}
}

func TestResolveURLForFetch(t *testing.T) {
	t.Setenv("ROVE_NATIVE_URL", "http://127.0.0.1:47999")
	tests := []struct {
		raw, base string
		want      string
		wantErr   string
	}{
		{"http://example.com/a", "", "http://example.com/a", ""},
		{"/start", "http://127.0.0.1:5000/home", "http://127.0.0.1:5000/start", ""},
		{"relative/path", "https://example.com/dir/page", "https://example.com/dir/relative/path", ""},
		{"http://127.0.0.1:47999/x", "", "", "bridge origin"},
		{"javascript:alert(1)", "", "", "unsupported URL scheme"},
		{"file:///tmp/x", "", "", "unsupported URL scheme"},
		{"", "http://example.com", "", "requires --url"},
		{"/x", "", "", "invalid fetch URL"},
	}
	for _, tc := range tests {
		got, err := resolveURLForFetch(tc.raw, tc.base)
		if tc.wantErr != "" {
			if err == nil || !strings.Contains(err.Error(), tc.wantErr) {
				t.Errorf("resolveURLForFetch(%q, %q) err = %v, want containing %q", tc.raw, tc.base, err, tc.wantErr)
			}
			continue
		}
		if err != nil || got != tc.want {
			t.Errorf("resolveURLForFetch(%q, %q) = %q, %v; want %q", tc.raw, tc.base, got, err, tc.want)
		}
	}
}

func TestFetchRedirectCookieIsolation(t *testing.T) {
	var mu sync.Mutex
	seen := map[string]string{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		seen[r.URL.Path] = r.Header.Get("Cookie")
		mu.Unlock()
		_, port, _ := strings.Cut(r.Host, ":")
		switch r.URL.Path {
		case "/start":
			w.Header().Set("Set-Cookie", "from_a=1; Path=/")
			http.Redirect(w, r, "http://localhost:"+port+"/end", http.StatusFound)
		case "/end":
			w.Header().Set("Set-Cookie", "from_b=2; Path=/")
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"ok":true,"n":2}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()
	u, err := url.Parse(srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	cookieFn := func(raw string) ([]*http.Cookie, error) {
		u, _ := url.Parse(raw)
		switch u.Hostname() {
		case "127.0.0.1":
			return []*http.Cookie{{Name: "a", Value: "1"}}, nil
		case "localhost":
			return []*http.Cookie{{Name: "b", Value: "2"}}, nil
		}
		return nil, nil
	}
	body := "ignored"
	stored := map[string][]string{}
	store := func(raw string, cookies []*http.Cookie) {
		host, _ := url.Parse(raw)
		for _, c := range cookies {
			stored[host.Hostname()] = append(stored[host.Hostname()], c.Name+"="+c.Value)
		}
	}
	res, err := fetchFromTab(context.Background(), "t1", "http://127.0.0.1:"+u.Port()+"/home", "/start", "POST",
		map[string]string{"Cookie": "evil=1", "X-Test": "yes"}, &body, cookieFn, store)
	if err != nil {
		t.Fatalf("fetchFromTab: %v", err)
	}
	mu.Lock()
	startCookie, endCookie := seen["/start"], seen["/end"]
	mu.Unlock()
	if startCookie != "a=1" {
		t.Fatalf("start hop cookie = %q, want a=1", startCookie)
	}
	if endCookie != "b=2" {
		t.Fatalf("redirect hop cookie = %q, want b=2 (A's cookie must not leak)", endCookie)
	}
	if res.Status != 200 || !res.OK || res.URL != "http://localhost:"+u.Port()+"/end" {
		t.Fatalf("fetch result = %+v", res)
	}
	parsed, _ := res.JSON.(map[string]any)
	if parsed["ok"] != true || parsed["n"] != float64(2) {
		t.Fatalf("fetch json = %v", res.JSON)
	}
	if !slices.Equal(stored["127.0.0.1"], []string{"from_a=1"}) || !slices.Equal(stored["localhost"], []string{"from_b=2"}) {
		t.Fatalf("stored cookies = %v, want redirect and final Set-Cookie per hop", stored)
	}
	t.Setenv("ROVE_NATIVE_URL", "http://localhost:"+u.Port())
	_, err = fetchFromTab(context.Background(), "t1", "http://127.0.0.1:"+u.Port()+"/home", "/start", "GET", nil, nil, cookieFn, nil)
	if err == nil || !strings.Contains(err.Error(), "bridge origin") {
		t.Fatalf("redirect to bridge origin err = %v", err)
	}
}

func TestClosedTabDoesNotReviveOrStrandWaiters(t *testing.T) {
	app, m := testApp(t)
	defer forgetManager(app)
	sess := m.sessionFor("t1")
	tb, err := m.newTab(sess, "", ownerAgent, true)
	if err != nil {
		t.Fatal(err)
	}
	ch := m.addWaiter(tb, "load")
	m.closeTab(sess, tb.id)
	select {
	case werr := <-ch:
		if werr == nil || !strings.Contains(werr.Error(), "closed") {
			t.Fatalf("waiter err = %v, want tab closed", werr)
		}
	default:
		t.Fatal("closing a tab did not wake its load waiter")
	}
	if err := m.ensureViewMain(tb); err == nil || !strings.Contains(err.Error(), "tab is closed") {
		t.Fatalf("ensureViewMain after close = %v, want tab is closed", err)
	}
}

func TestBrowserIPCDispatch(t *testing.T) {
	app, m := testApp(t)
	defer forgetManager(app)
	t.Setenv("ROVE_NATIVE_URL", "http://127.0.0.1:47999")
	m.sessionFor("t1")

	list := ipcResult(t, ipcMethod(t, m, "tab.list", map[string]any{"taskId": "t1"}))
	tabs, _ := list["tabs"].([]any)
	if len(tabs) != 1 || list["activeTabId"] != "t1" {
		t.Fatalf("initial tab.list = %v", list)
	}
	created := ipcResult(t, ipcMethod(t, m, "tab.new", map[string]any{"taskId": "t1"}))
	if created["id"] != "t2" || created["owner"] != ownerAgent || created["active"] != true {
		t.Fatalf("tab.new = %v", created)
	}
	focused := ipcResult(t, ipcMethod(t, m, "tab.focus", map[string]any{"taskId": "t1", "id": "t1"}))
	if focused["id"] != "t1" || focused["active"] != true {
		t.Fatalf("tab.focus = %v", focused)
	}
	list = ipcResult(t, ipcMethod(t, m, "tab.list", map[string]any{"taskId": "t1"}))
	if list["activeTabId"] != "t1" {
		t.Fatalf("activeTabId after focus = %v", list["activeTabId"])
	}

	hand := ipcResult(t, ipcMethod(t, m, "handoff", map[string]any{"taskId": "t1", "id": "t2", "reason": "Sign in"}))
	if hand["owner"] != ownerHuman || hand["previousOwner"] != ownerAgent || hand["reason"] != "Sign in" {
		t.Fatalf("handoff = %v", hand)
	}
	list = ipcResult(t, ipcMethod(t, m, "tab.list", map[string]any{"taskId": "t1"}))
	found := false
	for _, raw := range list["tabs"].([]any) {
		tm := raw.(map[string]any)
		if tm["id"] == "t2" {
			found = tm["owner"] == ownerHuman && tm["handoffReason"] == "Sign in"
		}
	}
	if !found {
		t.Fatalf("handoff reason missing from tab.list: %v", list)
	}

	code, msg := ipcErr(t, ipcMethod(t, m, "eval", map[string]any{"taskId": "t1", "id": "t2", "expr": "1+1"}))
	if code != "OWNER_HUMAN" || !strings.Contains(msg, `"t2"`) || !strings.Contains(msg, "--force") {
		t.Fatalf("eval owner gate = %s: %s", code, msg)
	}
	code, _ = ipcErr(t, ipcMethod(t, m, "batch", map[string]any{
		"taskId": "t1", "id": "t2",
		"steps": []any{map[string]any{"action": "click", "selector": "#inc"}},
	}))
	if code != "OWNER_HUMAN" {
		t.Fatalf("batch owner gate = %s", code)
	}
	code, _ = ipcErr(t, ipcMethod(t, m, "eval", map[string]any{"taskId": "t1", "id": "t2", "expr": "1+1", "force": true}))
	if code != "BROWSER_UNAVAILABLE" {
		t.Fatalf("eval without window = %s", code)
	}
	empty := ipcResult(t, ipcMethod(t, m, "batch", map[string]any{"taskId": "t1", "id": "t2", "steps": []any{}}))
	if empty["ok"] != true || empty["total"] != float64(0) || empty["completed"] != float64(0) {
		t.Fatalf("empty batch = %v", empty)
	}

	back := ipcResult(t, ipcMethod(t, m, "tab.handoff", map[string]any{"taskId": "t1", "id": "t2", "owner": ownerAgent}))
	if back["owner"] != ownerAgent || back["previousOwner"] != ownerHuman {
		t.Fatalf("handoff back = %v", back)
	}

	code, msg = ipcErr(t, ipcMethod(t, m, "tab.new", map[string]any{"taskId": "t1", "url": "javascript:alert(1)"}))
	if code != "BROWSER_ERROR" || !strings.Contains(msg, "invalid URL") {
		t.Fatalf("tab.new bad URL = %s: %s", code, msg)
	}
	code, msg = ipcErr(t, ipcMethod(t, m, "nav", map[string]any{"taskId": "t1", "id": "t1", "url": "http://127.0.0.1:47999/p", "force": true}))
	if code != "BROWSER_ERROR" || !strings.Contains(msg, "bridge origin") {
		t.Fatalf("nav bridge origin = %s: %s", code, msg)
	}
	code, msg = ipcErr(t, ipcMethod(t, m, "nav", map[string]any{"taskId": "t1", "id": "t1"}))
	if code != "BAD_FLAG" || !strings.Contains(msg, "nav requires") {
		t.Fatalf("nav missing args = %s: %s", code, msg)
	}
	code, msg = ipcErr(t, ipcMethod(t, m, "fetch", map[string]any{"taskId": "t1", "id": "t1", "url": "http://127.0.0.1:47999/x"}))
	if code != "BROWSER_ERROR" || !strings.Contains(msg, "bridge origin") {
		t.Fatalf("fetch bridge origin = %s: %s", code, msg)
	}
	code, _ = ipcErr(t, ipcMethod(t, m, "eval", map[string]any{"taskId": "t1", "id": "t1"}))
	if code != "BAD_FLAG" {
		t.Fatalf("eval missing expr = %s", code)
	}
	code, _ = ipcErr(t, ipcMethod(t, m, "screenshot", map[string]any{"taskId": "t1", "id": "t1"}))
	if code != "BROWSER_UNAVAILABLE" {
		t.Fatalf("screenshot without window = %s", code)
	}
	code, _ = ipcErr(t, ipcMethod(t, m, "nope", nil))
	if code != "UNKNOWN_METHOD" {
		t.Fatalf("unknown method = %s", code)
	}
	code, _ = ipcErr(t, ipcRaw(t, m, `{"id":"x"}`))
	if code != "BAD_REQUEST" {
		t.Fatalf("missing method = %s", code)
	}
	bad := ipcRaw(t, m, `{"id":7,"method":"tab.list"}`)
	if errObj, _ := bad["error"].(map[string]any); bad["id"] != "0" || errObj["code"] != "BAD_REQUEST" {
		t.Fatalf("non-string id response = %v", bad)
	}

	closed := ipcResult(t, ipcMethod(t, m, "tab.close", map[string]any{"taskId": "t1", "id": "t2"}))
	if closed["closed"] != true || closed["id"] != "t2" {
		t.Fatalf("tab.close = %v", closed)
	}
	code, _ = ipcErr(t, ipcMethod(t, m, "tab.close", map[string]any{"taskId": "t1", "id": "t2"}))
	if code != "TAB_NOT_FOUND" {
		t.Fatalf("closing missing tab = %s", code)
	}
}

func newTestManager(t *testing.T) (*state.App, *manager) {
	t.Helper()
	t.Setenv("ROVE_NATIVE_BROWSER_STATE", filepath.Join(t.TempDir(), "browser-tabs.json"))
	app := state.New(bridge.Config{URL: "http://127.0.0.1:1"}, "")
	m := managerFor(app)
	return app, m
}

func sendSocketLine(t *testing.T, path, line string) map[string]any {
	t.Helper()
	conn, err := net.DialTimeout("unix", path, 2*time.Second)
	if err != nil {
		t.Fatalf("dial %s: %v", path, err)
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(5 * time.Second))
	if _, err := conn.Write([]byte(line + "\n")); err != nil {
		t.Fatalf("write: %v", err)
	}
	reply, err := bufio.NewReader(conn).ReadString('\n')
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	var out map[string]any
	if err := json.Unmarshal([]byte(strings.TrimSpace(reply)), &out); err != nil {
		t.Fatalf("response JSON %q: %v", reply, err)
	}
	return out
}

func TestManagerAdoptsPendingReceiver(t *testing.T) {
	t.Setenv("ROVE_NATIVE_BROWSER_STATE", filepath.Join(t.TempDir(), "browser-tabs.json"))
	m := newManager(nil)
	m.hasLoop = true
	managersMu.Lock()
	pending = m
	managersMu.Unlock()
	app := state.New(bridge.Config{URL: "http://127.0.0.1:1"}, "")
	defer forgetManager(app)
	got := managerFor(app)
	if got != m {
		t.Fatal("managerFor did not adopt the pre-panel receiver")
	}
	if got.appPtr() != app {
		t.Fatal("adopted manager did not receive the app")
	}
	managersMu.Lock()
	if pending != nil {
		t.Fatal("pending receiver was not cleared after adoption")
	}
	managersMu.Unlock()
}

func TestIPCOptInAndSocketLifecycle(t *testing.T) {
	app, m := newTestManager(t)
	defer forgetManager(app)
	t.Setenv("ROVE_DESKTOP_BROWSER_SOCKET_PATH", "")
	m.startIPC()
	if m.ipc != nil {
		t.Fatal("IPC started without ROVE_DESKTOP_BROWSER_SOCKET_PATH")
	}

	path := filepath.Join(t.TempDir(), "ipc.sock")
	t.Setenv("ROVE_DESKTOP_BROWSER_SOCKET_PATH", path)
	m.sessionFor("t1")
	m.startIPC()
	if m.ipc == nil {
		t.Fatal("IPC did not start with explicit socket path")
	}
	fi, err := os.Lstat(path)
	if err != nil {
		t.Fatalf("socket missing: %v", err)
	}
	if fi.Mode().Perm() != 0o600 {
		t.Fatalf("socket mode = %v, want 0600", fi.Mode().Perm())
	}

	resp := sendSocketLine(t, path, `{"id":"1","method":"tab.list","params":{"taskId":"t1"}}`)
	if resp["ok"] != true || resp["id"] != "1" {
		t.Fatalf("socket response = %v", resp)
	}
	if r, _ := resp["result"].(map[string]any); len(r["tabs"].([]any)) != 1 {
		t.Fatalf("socket tab.list = %v", resp)
	}

	app2, m2 := newTestManager(t)
	defer forgetManager(app2)
	m2.startIPC()
	if m2.ipc != nil {
		t.Fatal("second manager took over a live socket")
	}
	resp = sendSocketLine(t, path, `{"id":"2","method":"tab.list","params":{"taskId":"t1"}}`)
	if resp["ok"] != true {
		t.Fatalf("original socket stopped answering: %v", resp)
	}

	m.shutdown()
	if m.ipc != nil {
		t.Fatal("shutdown did not release IPC")
	}
	if _, err := os.Lstat(path); !os.IsNotExist(err) {
		t.Fatalf("socket file still exists after close: %v", err)
	}
}

func TestIPCStaleSocketAndNonSocket(t *testing.T) {
	path := filepath.Join(t.TempDir(), "stale.sock")
	ln, err := net.Listen("unix", path)
	if err != nil {
		t.Fatal(err)
	}
	ln.(*net.UnixListener).SetUnlinkOnClose(false)
	_ = ln.Close()
	if _, err := os.Lstat(path); err != nil {
		t.Fatalf("expected stale socket file: %v", err)
	}
	app, m := newTestManager(t)
	defer forgetManager(app)
	t.Setenv("ROVE_DESKTOP_BROWSER_SOCKET_PATH", path)
	m.startIPC()
	if m.ipc == nil {
		t.Fatal("IPC did not replace a stale socket")
	}
	resp := sendSocketLine(t, path, `{"id":"1","method":"tab.list","params":{}}`)
	if resp["ok"] != true {
		t.Fatalf("socket after stale replace = %v", resp)
	}
	m.shutdown()

	notSocket := filepath.Join(t.TempDir(), "plain")
	if err := os.WriteFile(notSocket, []byte("keep"), 0o600); err != nil {
		t.Fatal(err)
	}
	app2, m2 := newTestManager(t)
	defer forgetManager(app2)
	t.Setenv("ROVE_DESKTOP_BROWSER_SOCKET_PATH", notSocket)
	m2.startIPC()
	if m2.ipc != nil {
		t.Fatal("IPC listened over a regular file")
	}
	data, err := os.ReadFile(notSocket)
	if err != nil || string(data) != "keep" {
		t.Fatalf("regular file was touched: %q, %v", data, err)
	}
}

func TestIPCSocketTooLongLine(t *testing.T) {
	app, m := newTestManager(t)
	defer forgetManager(app)
	path := filepath.Join(t.TempDir(), "ipc.sock")
	t.Setenv("ROVE_DESKTOP_BROWSER_SOCKET_PATH", path)
	m.startIPC()
	if m.ipc == nil {
		t.Fatal("IPC did not start")
	}
	defer m.shutdown()
	conn, err := net.DialTimeout("unix", path, 2*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(10 * time.Second))
	big := `{"id":"big","method":"eval","params":{"expr":"` + strings.Repeat("a", maxIPCLineBytes+10) + `"}}`
	go func() { _, _ = conn.Write([]byte(big + "\n")) }()
	reply, err := bufio.NewReader(conn).ReadString('\n')
	if err != nil {
		t.Fatalf("read oversized reply: %v", err)
	}
	resp := map[string]any{}
	if err := json.Unmarshal([]byte(strings.TrimSpace(reply)), &resp); err != nil {
		t.Fatalf("response %q: %v", reply, err)
	}
	e, _ := resp["error"].(map[string]any)
	if resp["id"] != "0" || e["code"] != "BAD_REQUEST" || !strings.Contains(fmt.Sprint(e["message"]), "size limit") {
		t.Fatalf("oversized line response = %v", resp)
	}
}
