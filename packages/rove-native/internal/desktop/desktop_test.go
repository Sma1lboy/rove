package desktop

import (
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func TestRedactHidesTokensAndSecrets(t *testing.T) {
	in := "open http://127.0.0.1:7878/ws?token=abc123&x=1 Authorization: Bearer sk-secret token: \"quoted\" https://relay/#code=PAIRCODE&token=zzz"
	out := Redact(in)
	for _, leaked := range []string{"abc123", "sk-secret", `"quoted"`, "PAIRCODE", "zzz"} {
		if strings.Contains(out, leaked) {
			t.Fatalf("redact leaked %q: %s", leaked, out)
		}
	}
}

func TestBridgeHTTPURL(t *testing.T) {
	if got := BridgeHTTPURL("ws://127.0.0.1:47995/ws"); got != "http://127.0.0.1:47995" {
		t.Fatalf("url = %q", got)
	}
	if got := BridgeHTTPURL("wss://rove.example/base/ws"); got != "https://rove.example/base" {
		t.Fatalf("url = %q", got)
	}
}

func TestRemoteTargetOnlyHTTP(t *testing.T) {
	if _, err := RemoteTarget("https://relay.example/#code=1&token=2"); err != nil {
		t.Fatalf("https rejected: %v", err)
	}
	for _, raw := range []string{"file:///etc/passwd", "javascript:alert(1)", "ftp://x", "", ":bad"} {
		if _, err := RemoteTarget(raw); err == nil {
			t.Fatalf("accepted %q", raw)
		}
	}
}

func TestInstallCommandOverrideAndPlainOutput(t *testing.T) {
	t.Setenv("ROVE_DESKTOP_INSTALL_CMD", "echo install")
	run, shown := InstallCommand()
	if run != "echo install" || shown != "echo install" {
		t.Fatalf("install = %q / %q", run, shown)
	}
	if got := PlainOutput("\x1b[31mred\x1b[0m\r\nnext"); got != "red\nnext" {
		t.Fatalf("plain = %q", got)
	}
}

func TestPendingCountUsesAvailableAttention(t *testing.T) {
	tasks := []bridge.TaskRow{{ID: "t1"}, {ID: "gone", Deleting: true}}
	rows := []AttentionRow{
		{TaskID: "t1", TabID: "tab-1", State: "permission_needed"},
		{TaskID: "t1", State: "turn_complete", Later: true},
		{TaskID: "gone", State: "turn_complete"},
		{State: "decision_needed", GateID: "g1"},
		{State: "routine_failed"},
		{TaskID: "t1", State: "report_missing"},
	}
	if got := PendingCount(rows, tasks); got != 4 {
		t.Fatalf("pending = %d, want 4", got)
	}
}

func TestMenuAcceleratorConversion(t *testing.T) {
	if runtime.GOOS == "darwin" {
		cases := map[string]string{
			"cmd+k": "Command+K", "cmd+,": "Command+,", "cmd+/": "Command+/",
			"cmd+[": "Command+[", "cmd+plus": "Command+Plus", "f1": "F1",
		}
		for in, want := range cases {
			if got := accelerator(in); got != want {
				t.Fatalf("accelerator(%q) = %q, want %q", in, got, want)
			}
		}
		if got := macDesktopChord("ctrl+]"); got != "cmd+]" {
			t.Fatalf("mac chord = %q", got)
		}
		keys := resolveMenuKeys([]menuKeyRow{
			{ID: "palette.open", Keys: []string{"cmd+p"}},
			{ID: "help.open", Keys: []string{"f1"}},
			{ID: "attention.next", Keys: []string{"ctrl+j"}},
		})
		if keys["palette.open"] != "cmd+p" || keys["help.open"] != "cmd+/" || keys["attention.next"] != "cmd+j" {
			t.Fatalf("resolved menu keys = %v", keys)
		}
	}
	if got := BridgeHTTPURL("ws://127.0.0.1:7878/ws"); got != "http://127.0.0.1:7878" {
		t.Fatalf("home url = %q", got)
	}
}

func TestDroppedFolderOpensNewSession(t *testing.T) {
	dir := t.TempDir()
	reg := &feature.Registry{}
	reg.AddPage(feature.Page{ID: "new-session", Title: func() string { return "New" }, View: func(*state.App, *feature.Registry) {}})
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	tt := ui.NewTester(func() {
		app.Attach(ui.Current())
		ui.Text("drop-view")
	}, 400, 300)
	HandleDroppedPaths(app, reg, []string{dir, filepath.Join(dir, "missing")})
	tt.Frame()
	if app.Page.Peek() != "new-session" {
		t.Fatalf("page = %q", app.Page.Peek())
	}
	if got := TakeDroppedFolder(); got != dir {
		t.Fatalf("pending folder = %q, want %q", got, dir)
	}
}

func TestSetupAndFailureViewsRender(t *testing.T) {
	i18n.Set("zh")
	tt := ui.NewTester(SetupView(SetupDeps{
		Find:   func() (string, error) { return "", nil },
		Choose: func(parent *mygo.Window) {},
	}), 620, 480)
	for _, want := range []string{"安装 Rove 开始使用", "安装 Rove", "我已经装好了：选择 rove 程序…"} {
		if !tt.HasText(want) {
			t.Fatalf("setup view missing %q: %q", want, tt.Texts())
		}
	}
	ff := ui.NewTester(FailureView("boom token=secret", "ws://127.0.0.1:1/ws"), 760, 520)
	if ff.HasText("token=secret") {
		t.Fatalf("failure view leaked token: %q", ff.Texts())
	}
	for _, want := range []string{"Rove 无法启动", "重试", "选择 rove…", "退出", "显示日志文件"} {
		if !ff.HasText(want) {
			t.Fatalf("failure view missing %q: %q", want, ff.Texts())
		}
	}
}
