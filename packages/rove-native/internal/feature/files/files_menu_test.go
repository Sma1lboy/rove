package files

import (
	"errors"
	"testing"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
)

func TestRecentFilesAndSearchFocus(t *testing.T) {
	fb := newFake()
	fb.files = []string{"a.go", "b.go"}
	fb.texts["a.go"] = "package a\n"
	fb.texts["b.go"] = "package b\n"
	fb.revs["a.go"] = "r1"
	fb.revs["b.go"] = "r1"
	app, m := testModel(t, fb)
	tt := ui.NewTester(func() { view(app, m, panelFiles) }, 400, 720)
	s := m.session("t1")
	if err := tt.Click("a.go"); err != nil {
		t.Fatal(err)
	}
	tt.Click("返回")
	if len(s.recent) != 1 || s.recent[0] != "a.go" {
		t.Fatalf("recent = %q", s.recent)
	}
	// Focusing the empty search shows recent files instead of the tree.
	if err := tt.Focus("搜索文件内容"); err != nil {
		t.Fatalf("focus search: %v", err)
	}
	tt.Frame()
	if !s.searchOpen || !tt.HasText("最近") || !tt.HasText("a.go") || tt.HasText("全部文件") {
		t.Fatalf("recent list not shown: open=%v texts=%q", s.searchOpen, tt.Texts())
	}
	// Escape closes the empty search and brings the tree back.
	tt.Key(0, ui.KeyEscape)
	tt.Frame()
	if s.searchOpen || !tt.HasText("全部文件") {
		t.Fatalf("escape did not close search: %q", tt.Texts())
	}
	// Recent order keeps the newest first and open dedupes.
	m.openFile(s, "b.go")
	m.openFile(s, "a.go")
	if len(s.recent) != 2 || s.recent[0] != "a.go" || s.recent[1] != "b.go" {
		t.Fatalf("recent order = %q", s.recent)
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Errorf("untracked reads: %v", u)
	}
	if w := tt.OwnedWrites(); len(w) > 0 {
		t.Errorf("writes in view or effect: %v", w)
	}
}

func TestResolveMarkdownTargetAndLinkOpen(t *testing.T) {
	cases := []struct {
		from, target, root string
		want               string
		ok                 bool
	}{
		{"docs/a.md", "b.md", "/wt", "docs/b.md", true},
		{"docs/a.md", "../src/x.go", "/wt", "src/x.go", true},
		{"README.md", "./guide.md#intro", "/wt", "guide.md", true},
		{"README.md", "src/app.ts:12", "/wt", "src/app.ts", true},
		{"README.md", "https://example.com", "/wt", "", false},
		{"README.md", "mailto:a@b.c", "/wt", "", false},
		{"README.md", "#anchor", "/wt", "", false},
		{"README.md", "../../etc/passwd", "/wt", "", false},
		{"README.md", "/wt/docs/x.md", "/wt", "docs/x.md", true},
		{"README.md", "/etc/passwd", "/wt", "", false},
		{"README.md", "/wt/../other/x", "/wt", "", false},
	}
	for _, c := range cases {
		got, ok := resolveMarkdownTarget(c.from, c.target, c.root)
		if ok != c.ok || got != c.want {
			t.Errorf("resolve(%q, %q, %q) = %q,%v want %q,%v", c.from, c.target, c.root, got, ok, c.want, c.ok)
		}
	}

	fb := newFake()
	fb.files = []string{"README.md", "docs/guide.md"}
	fb.texts["README.md"] = "# Readme\n\n[guide](docs/guide.md)\n"
	fb.texts["docs/guide.md"] = "guide text\n"
	fb.revs["README.md"] = "r1"
	fb.revs["docs/guide.md"] = "r1"
	app, m := testModel(t, fb)
	tt := ui.NewTester(func() { view(app, m, panelFiles) }, 420, 720)
	s := m.session("t1")
	if err := tt.Click("README.md"); err != nil {
		t.Fatal(err)
	}
	c := s.content
	if c == nil || c.kind != contentMarkdown {
		t.Fatalf("markdown not open: %+v", c)
	}
	opts := m.markdownOptions(s, c)
	if !opts.OnLink("docs/guide.md") {
		t.Fatalf("relative link not handled")
	}
	if s.opened != "docs/guide.md" {
		t.Fatalf("link did not open target: %q", s.opened)
	}
	if opts.OnLink("https://example.com") || opts.OnLink("#x") {
		t.Fatalf("external or anchor link handled by files")
	}
	if opts.LoadImage == nil {
		t.Fatalf("no image loader when root known")
	}
}

func TestAttachAskInChatAndFileOps(t *testing.T) {
	fb := newFake()
	fb.files = []string{"a.go"}
	fb.texts["a.go"] = "package a\n"
	fb.revs["a.go"] = "r1"
	app, m := testModel(t, fb)
	tt := ui.NewTester(func() { view(app, m, panelFiles) }, 420, 720)
	s := m.session("t1")
	var inserted string
	focused := false
	composerHandle = feature.ComposerHandle{
		Insert: func(text string) { inserted += text },
		Focus:  func() { focused = true },
	}
	defer func() { composerHandle = feature.ComposerHandle{} }()
	m.attachToPrompt(s, "@a.go ")
	if inserted != "@a.go " {
		t.Fatalf("prompt insert = %q", inserted)
	}
	m.askInChat(s, "a.go", 4, 4)
	m.askInChat(s, "a.go", 4, 6)
	if inserted != "@a.go @a.go (line 4) @a.go (lines 4-6) " || !focused {
		t.Fatalf("ask insert = %q focused=%v", inserted, focused)
	}
	composerHandle = feature.ComposerHandle{}
	m.attachToPrompt(s, "@a.go ")
	tt.Frame()
	if !s.fileNoticeErr || !tt.HasText("这个会话里没有在运行的 agent——没有地方可以提及。") {
		t.Fatalf("no-engine notice missing: %v %q", s.fileNoticeErr, tt.Texts())
	}
	if err := tt.Click("关闭提示"); err != nil {
		t.Fatalf("dismiss: %v", err)
	}
	tt.Frame()
	if s.fileNotice != "" {
		t.Fatalf("notice not dismissed")
	}
	m.runFileOp(s, "file.openExternal", "a.go", "已在 Mac 上用系统应用打开")
	if fb.last("file.openExternal").args["path"] != "a.go" || s.fileNotice != "已在 Mac 上用系统应用打开" || s.fileNoticeErr {
		t.Fatalf("openExternal: args=%+v notice=%q", fb.last("file.openExternal").args, s.fileNotice)
	}
	m.runFileOp(s, "file.openTerminal", "a.go", "")
	if fb.last("file.openTerminal").args["taskId"] != "t1" {
		t.Fatalf("openTerminal args = %+v", fb.last("file.openTerminal").args)
	}
	fb.fail["file.reveal"] = errors.New("reveal broke")
	m.runFileOp(s, "file.reveal", "a.go", "")
	tt.Frame()
	if !s.fileNoticeErr || s.fileNotice != "reveal broke" || !tt.HasText("reveal broke") {
		t.Fatalf("reveal error notice = %q err=%v", s.fileNotice, s.fileNoticeErr)
	}
}
