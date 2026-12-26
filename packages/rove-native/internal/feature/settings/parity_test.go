package settings

import (
	"encoding/json"
	"runtime"
	"testing"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

func TestSearchJumpHighlightsAndScrollsToRow(t *testing.T) {
	app, m := testModel(t)
	tt := ui.NewTester(testerView(app), 1000, 560)
	tt.Frame()
	m.query.Set("分屏面板")
	tt.Frame()
	if !tt.HasText("分屏面板") {
		t.Fatalf("search result missing: %q", tt.Texts())
	}
	if err := tt.Click("分屏面板"); err != nil {
		t.Fatalf("click search result: %v", err)
	}
	for i := 0; i < 3; i++ {
		tt.Frame()
		runtime.Gosched()
	}
	if got := m.section.Peek(); got != "appearance" {
		t.Fatalf("section after jump = %q, want appearance", got)
	}
	if got := m.highlight.Peek(); got != "appearance.splitStyle" {
		t.Fatalf("highlight after jump = %q, want appearance.splitStyle", got)
	}
	rect, ok := tt.Find("分屏面板")
	if !ok {
		t.Fatal("jumped row is not laid out")
	}
	if rect.Y < 0 || rect.Y+rect.H > 560 {
		t.Fatalf("jumped row is off-screen: %+v", rect)
	}
}

func TestApplySideEffectsPreservesUIFontSize(t *testing.T) {
	app, m := testModel(t)
	withSize := snap{values: map[string]json.RawMessage{
		"locale":     json.RawMessage(`"zh"`),
		"themeMode":  json.RawMessage(`"dark"`),
		"uiFontSize": json.RawMessage(`16`),
	}}
	m.applySideEffects(withSize)
	if got := app.Prefs.Peek().UIFontSize; got != 16 {
		t.Fatalf("uiFontSize after applySideEffects = %v, want 16", got)
	}
	m.applySideEffects(snap{values: map[string]json.RawMessage{
		"locale":    json.RawMessage(`"zh"`),
		"themeMode": json.RawMessage(`"dark"`),
	}})
	if got := app.Prefs.Peek().UIFontSize; got != 16 {
		t.Fatalf("uiFontSize lost on snapshot without uiFontSize = %v, want 16", got)
	}
}

func TestApplySideEffectsPreservesShellAndTerminalPrefs(t *testing.T) {
	app, m := testModel(t)
	app.Prefs.Set(state.Prefs{
		UIFontSize:        14,
		WorkingBorder:     "still",
		KeyHints:          false,
		MonoFont:          "Maple Mono",
		TermFontSize:      17,
		TermFontWeight:    600,
		TermLineHeight:    130,
		TermLetterSpacing: 2,
	})
	m.applySideEffects(snap{values: map[string]json.RawMessage{
		"locale":            json.RawMessage(`"zh"`),
		"themeMode":         json.RawMessage(`"dark"`),
		"uiFontSize":        json.RawMessage(`15`),
		"workingBorder":     json.RawMessage(`"flow"`),
		"keyHints":          json.RawMessage(`true`),
		"monoFont":          json.RawMessage(`"JetBrains Mono"`),
		"termFontSize":      json.RawMessage(`18`),
		"termFontWeight":    json.RawMessage(`500`),
		"termLineHeight":    json.RawMessage(`125`),
		"termLetterSpacing": json.RawMessage(`1.5`),
	}})
	got := app.Prefs.Peek()
	if got.WorkingBorder != "flow" || !got.KeyHints {
		t.Fatalf("shell prefs after applySideEffects = %+v", got)
	}
	if got.MonoFont != "JetBrains Mono" || got.TermFontSize != 18 || got.TermFontWeight != 500 || got.TermLineHeight != 125 || got.TermLetterSpacing != 1.5 {
		t.Fatalf("terminal prefs after applySideEffects = %+v", got)
	}
	m.applySideEffects(snap{values: map[string]json.RawMessage{
		"locale":    json.RawMessage(`"zh"`),
		"themeMode": json.RawMessage(`"dark"`),
	}})
	got = app.Prefs.Peek()
	if got.WorkingBorder != "flow" || !got.KeyHints {
		t.Fatalf("shell prefs lost on snapshot without shell keys = %+v", got)
	}
	if got.MonoFont != "JetBrains Mono" || got.TermFontSize != 18 || got.TermFontWeight != 500 || got.TermLineHeight != 125 || got.TermLetterSpacing != 1.5 {
		t.Fatalf("terminal prefs lost on snapshot without terminal keys = %+v", got)
	}
}

func TestRound2SettingsParityAdditions(t *testing.T) {
	app, m := testModel(t)
	tt := ui.NewTester(testerView(app), 1000, 1400)
	tt.Frame()
	for _, gone := range []string{"浏览器", "连接器", "模组", "电脑"} {
		if tt.HasText(gone) {
			t.Fatalf("native-only settings nav item %q still shown: %q", gone, tt.Texts())
		}
	}
	m.section.Set("appearance")
	tt.Frame()
	for _, want := range []string{"浏览 rove.run 上的更多主题", "让 agent 做一个", `const rove = "0O 1lI -> !="`, "会话列表", "进行中"} {
		if !tt.HasText(want) {
			t.Fatalf("appearance parity addition %q missing: %q", want, tt.Texts())
		}
	}
	m.section.Set("feedback")
	tt.Frame()
	if !tt.HasText("起草 issue") {
		t.Fatalf("feedback draft issue action missing: %q", tt.Texts())
	}
	m.section.Set("keys")
	ks := keysFor(m)
	prefixKey := "ctrl+a"
	ks.data.Set(kbData{
		Path:     "/tmp/keybindings.yaml",
		Exists:   true,
		Prefix:   kbPrefix{Key: &prefixKey, TimeoutMs: 5000},
		Mods:     nil,
		Warnings: nil,
	})
	ks.loaded.Set(1)
	tt.Frame()
	for _, want := range []string{"全局", "搜索命令", "屏幕入口 + 完整指南（默认）"} {
		if !tt.HasText(want) {
			t.Fatalf("keys parity addition %q missing: %q", want, tt.Texts())
		}
	}
}

func TestAppearanceAndGeneralExposeParityControls(t *testing.T) {
	app, m := testModel(t)
	tt := ui.NewTester(testerView(app), 1000, 900)
	tt.Frame()
	if !tt.HasText("语言") || !tt.HasText("标签栏") {
		t.Fatalf("general rows missing: %q", tt.Texts())
	}
	m.section.Set("appearance")
	tt.Frame()
	if !tt.HasText("运行中边框") {
		t.Fatalf("working border row missing: %q", tt.Texts())
	}
	m.query.Set("working border")
	tt.Frame()
	if !tt.HasText("运行中边框") {
		t.Fatalf("working border search missing: %q", tt.Texts())
	}
}

func TestEnginesIntegrationsInstallAndAbsentRow(t *testing.T) {
	app, m := testModel(t)
	es := enginesFor(m)
	es.mu.Lock()
	es.started = true
	es.mu.Unlock()
	es.data.Set(enginesData{Engines: []engineInfo{
		{ID: "claude", Name: "Claude Code", Enabled: true, Binary: "claude", BinaryFound: new(true), Hooks: "not-installed", Skill: "unsupported"},
		{ID: "custom", Name: "Aider", Custom: true, Enabled: true, Command: "aider", Binary: "aider", BinaryFound: new(true), Hooks: "installed", Skill: "unsupported"},
		{ID: "gemini", Name: "Gemini CLI", Binary: "gemini", BinaryFound: new(false), Install: new("npm install -g @google/gemini-cli"), Hooks: "unsupported", Skill: "unsupported"},
	}})
	es.loaded.Set(1)
	m.section.Set("engines")
	tt := ui.NewTester(testerView(app), 1000, 900)
	tt.Frame()
	for _, want := range []string{"引擎接入", "已安装 1/2", "安装缺失的（1）", "全部移除（1）", "不可用的引擎（1）", "跳过权限确认"} {
		if !tt.HasText(want) {
			t.Fatalf("engines page missing %q: %q", want, tt.Texts())
		}
	}
	if tt.HasText("Gemini CLI") {
		t.Fatalf("unavailable engines should be collapsed by default: %q", tt.Texts())
	}
	if err := tt.Click("不可用的引擎（1）"); err != nil {
		t.Fatalf("expand unavailable engines: %v", err)
	}
	tt.Frame()
	for _, want := range []string{"Gemini CLI", "安装"} {
		if !tt.HasText(want) {
			t.Fatalf("expanded unavailable engines missing %q: %q", want, tt.Texts())
		}
	}
	if err := tt.Click("不可用的引擎（1）"); err != nil {
		t.Fatalf("collapse unavailable engines: %v", err)
	}
	tt.Frame()
	if tt.HasText("Gemini CLI") {
		t.Fatalf("unavailable engines should collapse on toggle: %q", tt.Texts())
	}
	es.expanded.Set("custom")
	tt.Frame()
	if !tt.HasText("移除") {
		t.Fatalf("custom engine remove action missing: %q", tt.Texts())
	}
	m.query.Set("Gemini")
	tt.Frame()
	if !tt.HasText("Gemini") {
		t.Fatalf("engine search result missing: %q", tt.Texts())
	}
	if err := tt.Click("Gemini CLI"); err != nil {
		t.Fatalf("jump to absent engine: %v", err)
	}
	for i := 0; i < 3; i++ {
		tt.Frame()
		runtime.Gosched()
	}
	if !tt.HasText("Gemini CLI") {
		t.Fatalf("absent engine target should auto-expand: %q", tt.Texts())
	}
}

func TestModsMarketShowsEntriesAndOpensInstall(t *testing.T) {
	app, m := testModel(t)
	ms := modsFor(m)
	ms.plugins.mu.Lock()
	ms.plugins.started = true
	ms.plugins.mu.Unlock()
	ms.builtins.mu.Lock()
	ms.builtins.started = true
	ms.builtins.mu.Unlock()
	ms.market.mu.Lock()
	ms.market.started = true
	ms.market.mu.Unlock()
	ms.plugins.loaded.Set(1)
	ms.builtins.loaded.Set(1)
	ms.market.data.Set(marketReply{Entries: []marketEntry{
		{Ref: "sma1lboy/rove-mods/github-flow", Desc: "GitHub Flow", FirstParty: true},
		{Ref: "someone/other-mod", Desc: "Other mod", Stars: new(12)},
	}})
	ms.market.loaded.Set(1)
	m.section.Set("mods")
	tt := ui.NewTester(testerView(app), 1000, 900)
	tt.Frame()
	for _, want := range []string{"模组市场", "github-flow", "other-mod", "查看并安装", "Rove 官方", "★ 12"} {
		if !tt.HasText(want) {
			t.Fatalf("mods market missing %q: %q", want, tt.Texts())
		}
	}
	if err := tt.Click("查看并安装"); err != nil {
		t.Fatalf("click review install: %v", err)
	}
	tt.Frame()
	if !ms.installOpen.Peek() {
		t.Fatal("market install did not open the confirm dialog")
	}
}
