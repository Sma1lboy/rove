package browser

import (
	"math"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func testApp(t *testing.T) (*state.App, *manager) {
	t.Helper()
	t.Setenv("ROVE_NATIVE_BROWSER_STATE", filepath.Join(t.TempDir(), "browser-tabs.json"))
	app := state.New(bridge.Config{URL: "http://127.0.0.1:1"}, "")
	app.Selected.Set("t1")
	m := managerFor(app)
	return app, m
}

func forgetManager(app *state.App) {
	managersMu.Lock()
	delete(managers, app)
	managersMu.Unlock()
}

func TestNormalizeURL(t *testing.T) {
	t.Setenv("ROVE_NATIVE_URL", "http://127.0.0.1:47999")
	tests := []struct {
		in, want, problem string
	}{
		{"example.com", "https://example.com", ""},
		{"https://example.com/a?b=1#c", "https://example.com/a?b=1#c", ""},
		{"localhost:3000/x", "http://localhost:3000/x", ""},
		{"127.0.0.1:5173", "http://127.0.0.1:5173", ""},
		{"[::1]:8080", "http://localhost:8080", ""},
		{"example.com:8080/p", "https://example.com:8080/p", ""},
		{"http://bad host", "", "invalid"},
		{"mailto:a@b.c", "", "invalid"},
		{"javascript:alert(1)", "", "invalid"},
		{"file:///tmp/x", "", "invalid"},
		{"http://127.0.0.1:47999", "", "self"},
		{"http://127.0.0.1:47999/path", "", "self"},
		{"http://localhost:47999/path", "", "self"},
		{"http://[::1]:47999/path", "", "self"},
		{"localhost:47999", "", "self"},
		{"http://127.0.0.1:48000/path", "http://127.0.0.1:48000/path", ""},
	}
	for _, tc := range tests {
		got, problem := normalizeURL(tc.in)
		if got != tc.want || problem != tc.problem {
			t.Errorf("normalizeURL(%q) = %q, %q; want %q, %q", tc.in, got, problem, tc.want, tc.problem)
		}
	}
}

func TestBridgeOriginConfiguredAndAliases(t *testing.T) {
	bridgeOriginMu.Lock()
	prev := activeBridgeOrigin
	bridgeOriginMu.Unlock()
	defer func() {
		bridgeOriginMu.Lock()
		activeBridgeOrigin = prev
		bridgeOriginMu.Unlock()
	}()
	t.Setenv("ROVE_NATIVE_URL", "")
	setBridgeOriginURL("ws://127.0.0.1:51234/ws")
	for _, in := range []string{
		"http://127.0.0.1:51234/a",
		"http://localhost:51234/a",
		"http://[::1]:51234/a",
	} {
		if _, problem := normalizeURL(in); problem != "self" {
			t.Errorf("normalizeURL(%q) problem = %q, want self", in, problem)
		}
		if _, err := resolveURLForFetch(in, ""); err == nil || !strings.Contains(err.Error(), "bridge origin") {
			t.Errorf("resolveURLForFetch(%q) err = %v, want bridge origin", in, err)
		}
	}
	if _, problem := normalizeURL("http://localhost:51235/a"); problem != "" {
		t.Fatalf("other port marked %q", problem)
	}
	t.Setenv("ROVE_NATIVE_BROWSER_STATE", filepath.Join(t.TempDir(), "browser-tabs.json"))
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:54321/ws"}, "")
	if app.BridgeURL != "ws://127.0.0.1:54321/ws" {
		t.Fatalf("app.BridgeURL = %q", app.BridgeURL)
	}
	m := managerFor(app)
	defer forgetManager(app)
	if got := bridgeOrigin(); got != "http://localhost:54321" {
		t.Fatalf("bridgeOrigin from app config = %q", got)
	}
	if _, problem := normalizeURL("http://127.0.0.1:54321/x"); problem != "self" {
		t.Fatalf("configured bridge origin not rejected: %q", problem)
	}
	_ = m
}

func TestTabsPerSessionPersistAndReorder(t *testing.T) {
	app, m := testApp(t)
	defer forgetManager(app)

	s1 := m.sessionFor("t1")
	if tabs := s1.list(); len(tabs) != 1 || tabs[0].id != "t1" || tabs[0].cur().URL != "" {
		t.Fatalf("initial tabs = %+v", tabs)
	}
	first, err := m.newTab(s1, "example.com", ownerHuman, true)
	if err != nil || first == nil {
		t.Fatalf("newTab: %v", err)
	}
	if first.id != "t2" || s1.active.Peek() != "t2" || first.cur().URL != "https://example.com" {
		t.Fatalf("first new tab = %q active %q url %q", first.id, s1.active.Peek(), first.cur().URL)
	}
	second, err := m.newTab(s1, "localhost:3000", ownerHuman, true)
	if err != nil || second == nil || second.id != "t3" {
		t.Fatalf("second new tab: %v %+v", err, second)
	}
	if _, err := m.newTab(s1, "ftp://example.com", ownerHuman, true); err == nil {
		t.Fatal("unsupported scheme accepted")
	}
	m.moveTab(s1, "t3", 0)
	if ids := tabIDs(s1); !slices.Equal(ids, []string{"t3", "t1", "t2"}) {
		t.Fatalf("order = %v", ids)
	}
	m.setActive(s1, "t2")

	s2 := m.sessionFor("t2")
	if ids := tabIDs(s2); !slices.Equal(ids, []string{"t1"}) {
		t.Fatalf("t2 tabs = %v", ids)
	}
	if _, err := m.newTab(s2, "http://127.0.0.1:9/x", ownerAgent, true); err != nil {
		t.Fatal(err)
	}
	if ids := tabIDs(s2); !slices.Equal(ids, []string{"t1", "t2"}) || s2.active.Peek() != "t2" {
		t.Fatalf("t2 after add = %v active %q", ids, s2.active.Peek())
	}

	// Simulate an app restart: new manager reads the same state file.
	forgetManager(app)
	m2 := managerFor(app)
	r1 := m2.sessionFor("t1")
	if ids := tabIDs(r1); !slices.Equal(ids, []string{"t3", "t1", "t2"}) {
		t.Fatalf("restored order = %v", ids)
	}
	if r1.active.Peek() != "t2" {
		t.Fatalf("restored active = %q", r1.active.Peek())
	}
	if got := r1.find("t3").cur().URL; got != "http://localhost:3000" {
		t.Fatalf("restored t3 url = %q", got)
	}
	r2 := m2.sessionFor("t2")
	if got := r2.find("t2").cur().URL; got != "http://127.0.0.1:9/x" {
		t.Fatalf("restored t2 url = %q", got)
	}
	if r2.find("t2").cur().Owner != ownerAgent {
		t.Fatalf("restored owner = %q", r2.find("t2").cur().Owner)
	}
	// New tab ids never collide with restored tabs.
	third, err := m2.newTab(r1, "", ownerHuman, true)
	if err != nil || third == nil || third.id == "t1" || third.id == "t2" || third.id == "t3" {
		t.Fatalf("new tab after restore: %v %+v", err, third)
	}
}

func tabIDs(s *sessionState) []string {
	out := make([]string, 0, len(s.list()))
	for _, t := range s.list() {
		out = append(out, t.id)
	}
	return out
}

func TestCloseTabKeepsBlankTab(t *testing.T) {
	app, m := testApp(t)
	defer forgetManager(app)
	s := m.sessionFor("t1")
	t1, _ := m.newTab(s, "example.com", ownerHuman, true)
	m.closeTab(s, t1.id)
	if ids := tabIDs(s); !slices.Equal(ids, []string{"t1"}) {
		t.Fatalf("tabs after closing only real tab = %v", ids)
	}
	if s.activeTab() == nil || s.activeTab().cur().URL != "" {
		t.Fatalf("active after close = %+v", s.activeTab())
	}
	t2, _ := m.newTab(s, "https://a.example", ownerHuman, true)
	t3, _ := m.newTab(s, "https://b.example", ownerHuman, true)
	m.setActive(s, t3.id)
	m.closeTab(s, t3.id)
	if ids := tabIDs(s); !slices.Equal(ids, []string{"t1", t2.id}) {
		t.Fatalf("tabs after closing active = %v", ids)
	}
	if s.active.Peek() != t2.id {
		t.Fatalf("active after closing active = %q want %q", s.active.Peek(), t2.id)
	}
}

func TestPermissionsRemembered(t *testing.T) {
	app, m := testApp(t)
	defer forgetManager(app)
	s := m.sessionFor("t1")
	tb := s.activeTab()
	req := mygo.PermissionRequest{Origin: "https://example.com", Permissions: []mygo.Permission{mygo.PermissionCamera}}
	if m.permissionDecision(tb, req) {
		t.Fatal("first request granted without asking")
	}
	prompt := tb.perm.Peek()
	if prompt.Origin != "https://example.com" || !slices.Equal(prompt.Perms, []string{"camera"}) {
		t.Fatalf("prompt = %+v", prompt)
	}
	m.answerPermission(tb, true)
	if len(tb.perm.Peek().Perms) != 0 {
		t.Fatal("prompt stayed after allow")
	}
	if !m.permissionDecision(tb, req) {
		t.Fatal("allowed permission not remembered")
	}
	req2 := mygo.PermissionRequest{Origin: "https://example.com", Permissions: []mygo.Permission{mygo.PermissionMicrophone}}
	if m.permissionDecision(tb, req2) {
		t.Fatal("microphone granted without asking")
	}
	m.answerPermission(tb, false)
	if m.permissionDecision(tb, req2) {
		t.Fatal("denied permission not remembered")
	}
}

func TestHandoffAndProblemState(t *testing.T) {
	app, m := testApp(t)
	defer forgetManager(app)
	s := m.sessionFor("t1")
	tb := s.activeTab()
	var toasts []string
	m.toastFn = func(msg string, isErr bool) {
		if isErr {
			toasts = append(toasts, "err:"+msg)
		} else {
			toasts = append(toasts, msg)
		}
	}
	m.loadURL(tb, "example.com")
	if got := tb.cur().URL; got != "https://example.com" {
		t.Fatalf("url = %q", got)
	}
	m.loadURL(tb, "not a url")
	if got := tb.cur().Problem; got != i18n.T("browser.invalid") {
		t.Fatalf("problem = %q", got)
	}
	m.loadURL(tb, "localhost:3000")
	if got := tb.cur().Problem; got != "" || tb.cur().URL != "http://localhost:3000" {
		t.Fatalf("after valid url: problem=%q url=%q", tb.cur().Problem, tb.cur().URL)
	}
	ev := m.handoff(tb, ownerHuman, "Sign in")
	if ev["owner"] != ownerHuman || ev["reason"] != "Sign in" {
		t.Fatalf("handoff event = %+v", ev)
	}
	if v := tb.cur(); v.Owner != ownerHuman || v.HandoffReason != "Sign in" || v.HandoffDismissed {
		t.Fatalf("handoff state = %+v", v)
	}
	m.handoff(tb, ownerAgent, "")
	if v := tb.cur(); v.Owner != ownerAgent || v.HandoffReason != "" {
		t.Fatalf("hand back state = %+v", v)
	}
	if len(toasts) != 2 {
		t.Fatalf("toasts = %v", toasts)
	}
}

func TestBrowserPanelUI(t *testing.T) {
	app, m := testApp(t)
	defer forgetManager(app)
	tt := ui.NewTester(func() { viewBrowser(app, nil) }, 900, 720)
	tt.Frame()
	if !tt.HasText(i18n.T("browser.emptyPorts")) {
		t.Fatalf("blank page missing: %q", tt.Texts())
	}
	if !tt.HasText(i18n.T("browser.newTab")) {
		t.Fatalf("tab label missing: %q", tt.Texts())
	}
	if err := tt.Focus(i18n.T("browser.address")); err != nil {
		t.Fatal(err)
	}
	tt.Type("example.com")
	tt.Key(0, ui.KeyEnter)
	tt.Frame()
	s := m.sessionFor("t1")
	if got := s.activeTab().cur().URL; got != "https://example.com" {
		t.Fatalf("submitted url = %q", got)
	}
	if !tt.HasText("example.com") {
		t.Fatalf("tab label did not update: %q", tt.Texts())
	}
	// Invalid address shows the error page.
	if err := tt.Focus(i18n.T("browser.address")); err != nil {
		t.Fatal(err)
	}
	tt.Key(ui.Cmd, ui.KeyA)
	tt.Type("mailto:x@y.z")
	tt.Key(0, ui.KeyEnter)
	tt.Frame()
	if !tt.HasText(i18n.T("browser.invalid")) {
		t.Fatalf("invalid url page missing: %q", tt.Texts())
	}
	// New tab and session switching keep tabs apart.
	tt.Click(i18n.T("browser.newTabLabel"))
	tt.Frame()
	if len(s.list()) != 2 || s.active.Peek() != "t2" {
		t.Fatalf("after new tab: %v active %q", tabIDs(s), s.active.Peek())
	}
	rect, ok := tt.Find(i18n.T("browser.closeTab"))
	if !ok || rect.W <= 0 || rect.H <= 0 {
		t.Fatalf("tab close button not laid out: ok=%v rect=%+v", ok, rect)
	}
	if err := tt.Click(i18n.T("browser.closeTab")); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if ids := tabIDs(s); len(ids) != 1 || ids[0] != "t2" {
		t.Fatalf("close button did not close a tab: %v", ids)
	}
	if s.active.Peek() != "t2" {
		t.Fatalf("active after closing other tab = %q", s.active.Peek())
	}
	app.Selected.Set("t2")
	tt.Frame()
	if !tt.HasText(i18n.T("browser.emptyPorts")) {
		t.Fatalf("t2 blank page missing: %q", tt.Texts())
	}
	if len(m.sessionFor("t2").list()) != 1 {
		t.Fatalf("t2 tabs = %v", tabIDs(m.sessionFor("t2")))
	}
	app.Selected.Set("t1")
	tt.Frame()
	if ids := tabIDs(s); !slices.Equal(ids, []string{"t2"}) {
		t.Fatalf("t1 tabs after switch: %v", ids)
	}
}

func TestNarrowToolbarAndMoreMenu(t *testing.T) {
	app, m := testApp(t)
	defer forgetManager(app)
	tt := ui.NewTester(func() { viewBrowser(app, nil) }, 900, 720)
	tt.Frame()
	s := m.sessionFor("t1")
	tb := s.activeTab()
	m.loadURL(tb, "example.com")
	tt.Frame()
	addr, ok := tt.Find(i18n.T("browser.address"))
	if !ok || addr.W < 180 {
		t.Fatalf("address bar too narrow: ok=%v rect=%+v", ok, addr)
	}
	if _, ok := tt.Find(i18n.T("browser.more")); !ok {
		t.Fatal("More button missing")
	}
	if tt.HasText(i18n.T("browser.openExternal")) {
		t.Fatalf("secondary action should be inside More, not in the bar: %q", tt.Texts())
	}
	if err := tt.Click(i18n.T("browser.more")); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if !tt.HasText(i18n.T("browser.openExternal")) || !tt.HasText(i18n.T("browser.handToAgent")) {
		t.Fatalf("More menu items missing: %q", tt.Texts())
	}
	if !tt.HasText(i18n.T("browser.annotate")) || !tt.HasText(i18n.T("browser.pick")) {
		t.Fatalf("markup and pick actions missing from More: %q", tt.Texts())
	}
}

func TestActivityPillAndActionLabel(t *testing.T) {
	app, m := testApp(t)
	defer forgetManager(app)
	s := m.sessionFor("t1")
	tb := s.activeTab()
	m.loadURL(tb, "example.com")
	m.updateTab(tb, func(tv *tabView) { tv.Action = "click"; tv.ActionAt = 1 })
	tt := ui.NewTester(func() { viewBrowser(app, nil) }, 900, 720)
	tt.Frame()
	if !tt.HasText(i18n.T("browser.actionClick")) {
		t.Fatalf("activity pill missing: %q", tt.Texts())
	}
	if got := actionLabel("eval"); got != i18n.T("browser.actionRead") {
		t.Fatalf("actionLabel(eval) = %q", got)
	}
}

func TestFormatPickTextAndAnnotateConfig(t *testing.T) {
	p := pickedElement{
		URL: "https://example.com/app", Selector: "#go", Tag: "button",
		Attrs: map[string]string{"id": "go", "class": "primary"},
		Text:  "Go now", Rect: pickRect{X: 10, Y: 20, Width: 80, Height: 30},
		Viewport: pickViewport{Width: 345, Height: 702},
	}
	got := formatPickText(p)
	want := "Picked element on https://example.com/app\nselector: #go\nelement: <button id=\"go\" class=\"primary\">\ntext: \"Go now\"\nbox: 80×30 at (10, 20) in a 345×702 viewport\n"
	if got != want {
		t.Fatalf("formatPickText =\n%s\nwant\n%s", got, want)
	}
	if host := fileHost("http://127.0.0.1:47998/page/home"); host != "127.0.0.1" {
		t.Fatalf("fileHost = %q", host)
	}
	app, _ := testApp(t)
	defer forgetManager(app)
	if expr := buildAnnotateExpr(app); strings.Contains(expr, "__CONFIG__") || !strings.Contains(expr, i18n.T("browser.addToChat")) {
		t.Fatalf("annotate script did not receive localized config")
	}
	if expr := buildPickExpr(app); strings.Contains(expr, "__CONFIG__") || !strings.Contains(expr, `"meta"`) {
		t.Fatalf("pick script did not receive overlay type config")
	}
}

func TestSanitizePickRejectsHostilePageData(t *testing.T) {
	long := strings.Repeat("x", 2500)
	hostile := pickedElement{
		URL:      "https://evil.example/steal",
		Selector: "div\n\x00" + long,
		Tag:      "button\r\n\x00" + strings.Repeat("T", 200),
		Attrs: map[string]string{
			"id":         "id\n\x00" + strings.Repeat("a", 300),
			"role":       "button\r\n",
			"aria-label": "\x00\n" + strings.Repeat("b", 300),
			"class":      strings.Repeat("c", 120) + "\n\x07",
			"onclick":    "alert(1)",
		},
		Text:      "hello\nworld\t\x00" + strings.Repeat("z", 400),
		Component: "Widget\n\x00" + strings.Repeat("C", 300),
		Source:    "https://evil.example/x.js:1\r\n" + strings.Repeat("s", 500),
		Rect:      pickRect{X: math.NaN(), Y: -50, Width: math.Inf(1), Height: 99999},
		Viewport:  pickViewport{Width: 1e9, Height: math.NaN()},
	}
	got := sanitizePick(hostile, "http://localhost:47998/page/home", 345, 702)
	if got.URL != "http://localhost:47998/page/home" {
		t.Fatalf("url = %q, want WebView URL", got.URL)
	}
	if len([]rune(got.Selector)) > 1000 || strings.ContainsAny(got.Selector, "\n\r\x00") {
		t.Fatalf("selector not bounded/clean: len=%d", len([]rune(got.Selector)))
	}
	if len([]rune(got.Tag)) > 60 || strings.ContainsAny(got.Tag, "\n\r\x00") {
		t.Fatalf("tag not bounded/clean: %q", got.Tag)
	}
	if _, ok := got.Attrs["onclick"]; ok {
		t.Fatalf("unknown attr kept: %v", got.Attrs)
	}
	for k, v := range got.Attrs {
		if strings.ContainsAny(v, "\n\r\t\x00\x07") {
			t.Fatalf("attr %q contains control chars: %q", k, v)
		}
		if k == "class" {
			if len([]rune(v)) > 81 || !strings.HasSuffix(v, "…") {
				t.Fatalf("class not truncated like original: len=%d", len([]rune(v)))
			}
		} else if len([]rune(v)) > 120 {
			t.Fatalf("attr %q too long: %d", k, len([]rune(v)))
		}
	}
	if got.Attrs["role"] != "button" {
		t.Fatalf("role = %q", got.Attrs["role"])
	}
	if len([]rune(got.Text)) > 201 || !strings.HasSuffix(got.Text, "…") || strings.ContainsAny(got.Text, "\n\r\t\x00") {
		t.Fatalf("text not bounded/clean: len=%d", len([]rune(got.Text)))
	}
	if len([]rune(got.Component)) > 200 || len([]rune(got.Source)) > 400 || strings.ContainsAny(got.Component+got.Source, "\n\r\t\x00") {
		t.Fatalf("component/source not bounded/clean: %q %q", got.Component, got.Source)
	}
	if got.Rect.X < 0 || got.Rect.Y < 0 || got.Rect.X+got.Rect.Width > 345 || got.Rect.Y+got.Rect.Height > 702 {
		t.Fatalf("rect outside viewport: %+v", got.Rect)
	}
	if got.Rect.X != 0 || got.Rect.Y != 0 || got.Rect.Width != 0 || got.Rect.Height != 702 {
		t.Fatalf("clamped rect = %+v, want 0,0 0x702", got.Rect)
	}
	if got.Viewport.Width != 345 || got.Viewport.Height != 702 {
		t.Fatalf("viewport = %+v", got.Viewport)
	}
	formatted := formatPickText(got)
	if strings.Contains(formatted, "Picked element on https://evil.example") || strings.ContainsAny(formatted, "\x00\r\t") {
		t.Fatalf("formatted pick leaked hostile data: %q", formatted)
	}
	if !strings.Contains(formatted, "Picked element on http://localhost:47998/page/home") {
		t.Fatalf("formatted pick missing WebView URL: %q", formatted)
	}
}

func TestDeliveryKeepsOriginalSessionWhenSwitchedMidUpload(t *testing.T) {
	currentTask, currentTab := "t2", "tab-2"
	key := func(task, tab string) string { return task + "::" + tab }
	drafts := map[string]string{key("t2", "tab-2"): "unsent"}
	atts := map[string][]feature.Attachment{}
	focus := 0
	h := feature.ComposerHandle{
		TaskID: func() string { return currentTask },
		TabID:  func() string { return currentTab },
		InsertForTab: func(task, tab, text string) {
			drafts[key(task, tab)] += text
		},
		Insert: func(text string) { drafts[key(currentTask, currentTab)] += text },
		AddAttachmentForTab: func(task, tab string, a feature.Attachment) {
			atts[key(task, tab)] = append(atts[key(task, tab)], a)
		},
		Focus: func() { focus++ },
	}
	if !deliverPickToComposer(h, "t1", "tab-1", "Picked element\n", "element-127.0.0.1.png", "/tmp/e.png", "image") {
		t.Fatal("pick delivery reported no composer")
	}
	if drafts[key("t1", "tab-1")] != "Picked element\n" || drafts[key("t2", "tab-2")] != "unsent" {
		t.Fatalf("drafts after pick delivery: %v", drafts)
	}
	if len(atts[key("t1", "tab-1")]) != 1 || len(atts[key("t2", "tab-2")]) != 0 || focus != 0 {
		t.Fatalf("pick delivery atts=%v focus=%d", atts, focus)
	}
	if !deliverAnnotateToComposer(h, "t1", "tab-1", "browser-127.0.0.1.png", "/tmp/a.png", "image") {
		t.Fatal("annotate delivery reported no composer")
	}
	if len(atts[key("t1", "tab-1")]) != 2 || len(atts[key("t2", "tab-2")]) != 0 || focus != 0 {
		t.Fatalf("annotate delivery atts=%v focus=%d", atts, focus)
	}
	currentTask, currentTab = "t1", "tab-2"
	if !deliverPickToComposer(h, "t1", "tab-1", "second\n", "element-127.0.0.1.png", "/tmp/e2.png", "image") {
		t.Fatal("pick delivery while another tab of same task is shown failed")
	}
	if focus != 0 || drafts[key("t1", "tab-1")] != "Picked element\nsecond\n" || drafts[key("t1", "tab-2")] != "" {
		t.Fatalf("other-tab delivery focus=%d drafts=%v", focus, drafts)
	}
	currentTab = "tab-1"
	if !deliverPickToComposer(h, "t1", "tab-1", "third\n", "element-127.0.0.1.png", "/tmp/e3.png", "image") {
		t.Fatal("pick delivery on current tab failed")
	}
	if focus != 1 || len(atts[key("t1", "tab-1")]) != 4 {
		t.Fatalf("current-tab delivery focus=%d atts=%v", focus, atts)
	}
}

func TestBlankTabListsTaskPorts(t *testing.T) {
	app, m := testApp(t)
	defer forgetManager(app)
	s := m.sessionFor("t1")
	s.ports.Set([]pagePort{
		{Port: 5173, URL: "http://localhost:5173/", Command: "vite dev"},
		{Port: 3000, URL: "http://localhost:3000/", Command: "bun server"},
	})
	tt := ui.NewTester(func() { viewBrowser(app, nil) }, 900, 720)
	tt.Frame()
	if !tt.HasText("vite dev") || !tt.HasText(":5173") || !tt.HasText("bun server") {
		t.Fatalf("port rows missing: %q", tt.Texts())
	}
	if !tt.HasText(i18n.T("browser.empty")) {
		t.Fatalf("port hint missing: %q", tt.Texts())
	}
	if err := tt.Click("vite dev :5173"); err != nil {
		t.Fatal(err)
	}
	if got := s.activeTab().cur().URL; got != "http://localhost:5173/" {
		t.Fatalf("clicked port url = %q", got)
	}
}

func TestBannersRenderAndAct(t *testing.T) {
	app, m := testApp(t)
	defer forgetManager(app)
	tt := ui.NewTester(func() { viewBrowser(app, nil) }, 900, 720)
	tt.Frame()
	s := m.sessionFor("t1")
	tb := s.activeTab()
	tb.perm.Set(permRequest{Origin: "https://example.com", Perms: []string{"camera"}})
	tt.Frame()
	if !tt.HasText(i18n.T("browser.permissionTitle")) || !tt.HasText(i18n.T("browser.permissionDeny")) {
		t.Fatalf("permission banner missing: %q", tt.Texts())
	}
	if err := tt.Click(i18n.T("browser.permissionDeny")); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if len(tb.perm.Peek().Perms) != 0 {
		t.Fatal("deny did not clear permission prompt")
	}
	m.handoff(tb, ownerHuman, "Sign in")
	tt.Frame()
	if !tt.HasText(i18n.T("browser.handBackToAgent")) {
		t.Fatalf("handoff banner missing: %q", tt.Texts())
	}
	if err := tt.Click(i18n.T("browser.handBackToAgent")); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if tb.cur().Owner != ownerAgent || tb.cur().HandoffReason != "" {
		t.Fatalf("hand back did not clear handoff: %+v", tb.cur())
	}
}
