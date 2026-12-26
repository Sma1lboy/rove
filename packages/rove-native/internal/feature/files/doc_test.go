package files

import (
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/editor"

	"rove-native/internal/bridge"
)

func combinedSample() string {
	return strings.Join([]string{
		sampleDiff("src/app.ts"),
		sampleDiff("README.md"),
		"diff --git a/gen.min.js b/gen.min.js\nnew file mode 100644\nindex 000..111\n--- /dev/null\n+++ b/gen.min.js\n@@ -0,0 +1 @@\n+x\n",
		"diff --git a/src/old.ts b/src/renamed.ts\nsimilarity index 100%\nrename from src/old.ts\nrename to src/renamed.ts\n",
		"diff --git a/blob.bin b/blob.bin\nindex 111..222 100644\nBinary files a/blob.bin and b/blob.bin differ\n",
		"diff --git a/big.log b/big.log\nnew file mode 100644\nText not shown: +120 -0\n",
		"diff --git \"a/with space.txt\" \"b/with space.txt\"\n--- \"a/with space.txt\"\n+++ \"b/with space.txt\"\n@@ -1 +1 @@\n-a\n+b\n",
	}, "")
}

func TestDocBlockParsing(t *testing.T) {
	blocks := buildDocBlocks(combinedSample())
	var got []string
	for _, b := range blocks {
		got = append(got, b.path)
	}
	want := []string{"src/app.ts", "src/renamed.ts", "blob.bin", "big.log", "README.md", "with space.txt", "gen.min.js"}
	if strings.Join(got, ",") != strings.Join(want, ",") {
		t.Fatalf("order = %v, want %v", got, want)
	}
	by := map[string]*docBlock{}
	for _, b := range blocks {
		by[b.path] = b
	}
	app := by["src/app.ts"]
	if !app.hasHunks || !app.hasPatch || app.added != 1 || app.removed != 0 {
		t.Fatalf("src/app.ts = %+v", app)
	}
	if len(app.meta) != 2 || app.meta[0] != "--- a/src/app.ts" || app.meta[1] != "+++ b/src/app.ts" {
		t.Fatalf("src/app.ts meta = %q", app.meta)
	}
	if got := len(app.patch.Hunks); got == 0 {
		t.Fatalf("src/app.ts patch has no hunks")
	}
	ren := by["src/renamed.ts"]
	if ren.hasHunks || ren.note == nil || ren.note.Kind != "rename" || ren.note.From != "src/old.ts" {
		t.Fatalf("rename block = %+v", ren)
	}
	if b := by["blob.bin"]; b.note == nil || b.note.Kind != "binary" {
		t.Fatalf("binary block note = %+v", b.note)
	}
	if b := by["big.log"]; b.note == nil || b.note.Kind != "large" || b.added != 120 || b.removed != 0 {
		t.Fatalf("large stub block = %+v note=%+v", b, b.note)
	}
	if b := by["with space.txt"]; !b.hasHunks || !b.hasPatch || b.added != 1 || b.removed != 1 {
		t.Fatalf("quoted path block = %+v", b)
	}
	if !foldedByDefault("gen.min.js") || foldedByDefault("src/app.ts") {
		t.Fatalf("foldedByDefault wrong")
	}
	for path, group := range map[string]string{
		"src/app.ts":           "source",
		"tests/a_test.go":      "tests",
		"package.json":         "config",
		"docs/readme.md":       "docs",
		"bun.lock":             "generated",
		"dist/bundle.js":       "generated",
		".github/workflow.yml": "config",
	} {
		if g := groupOf(path); g != group {
			t.Errorf("groupOf(%q) = %q, want %q", path, g, group)
		}
	}
	if got := shapeText(blocks); !strings.Contains(got, "评审量") || !strings.Contains(got, "1 个生成文件") || strings.Contains(got, "锁文件") {
		t.Fatalf("shape = %q", got)
	}
	if shapeText(blocks[:1]) != "" {
		t.Fatalf("single file should have no shape line")
	}
}

func TestChangesPanelDocumentAndActions(t *testing.T) {
	fb := newFake()
	fb.files = []string{"a.go", "b.md", "gen.min.js", "new.go"}
	one, two := 1, 2
	fb.base = "main"
	fb.rows = []diffFileRow{
		{Path: "a.go", Status: "M", Added: &one, Deleted: &two, Scope: "working",
			Committed: &diffFileChange{Status: "M", Added: &one, Deleted: &two}},
		{Path: "b.md", Status: "M", Added: &one, Deleted: &two, Scope: "branch"},
		{Path: "new.go", Status: "?", Scope: "working"},
	}
	fb.docFn = func(_ string, scope string, args map[string]any) previewReply {
		text := combinedSample()
		switch scope {
		case "branch":
			text = sampleDiff("b.md")
		case "task":
			text = combinedSample() + sampleDiff("new.go")
		}
		if argBool(args, "ignoreWhitespace") {
			text = sampleDiff("a.go") + "diff --git a/ws.go b/ws.go\n--- a/ws.go\n+++ b/ws.go\n@@ -1 +1 @@\n-a\n+b\n"
		}
		return previewReply{Kind: "diff", Text: text}
	}
	app, m := testModel(t, fb)
	tt := ui.NewTester(func() { view(app, m, panelChanges) }, 420, 760)
	s := m.session("t1")
	if s.doc.kind != "diff" || len(s.doc.blocks) != 7 {
		t.Fatalf("doc = kind %q blocks %d %+v", s.doc.kind, len(s.doc.blocks), s.doc)
	}
	if fb.diffArg["."] != "working" {
		t.Fatalf("doc scope = %q", fb.diffArg["."])
	}
	call := fb.last("diff.file")
	if argStr(call.args, "path") != "." || argStr(call.args, "scope") != "working" {
		t.Fatalf("diff.file args = %+v", call.args)
	}
	if _, has := call.args["base"]; has {
		t.Fatalf("working scope sent base: %+v", call.args)
	}
	for _, text := range []string{"src/app.ts", "README.md", "gen.min.js", "main → 未提交的改动", "7 个文件", "已看 0/7"} {
		if !tt.HasText(text) {
			t.Errorf("missing text %q in %q", text, tt.Texts())
		}
	}
	if !tt.HasText("评审量") {
		t.Errorf("shape line missing: %q", tt.Texts())
	}
	// Generated files start folded; source files render their diff.
	if len(m.docItems(s)) != 7+6 {
		t.Fatalf("items = %d, want 13 (7 headers + 6 open blocks)", len(m.docItems(s)))
	}
	bs := m.blockDiffState(s, s.doc.byPath["src/app.ts"], editor.DiffUnified)
	if len(bs.Hunks()) == 0 || bs.Layout != editor.DiffUnified || !bs.FitContent {
		t.Fatalf("diff state = %+v", bs)
	}
	if st := m.blockDiffState(s, s.doc.byPath["README.md"], editor.DiffUnified); st == nil || len(st.Hunks()) == 0 {
		t.Fatalf("README diff state missing")
	}

	// Fold a file, then mark another viewed: marking viewed folds it too.
	if err := tt.Click("折叠 README.md"); err != nil {
		t.Fatalf("fold click: %v", err)
	}
	if !m.isFolded(s, s.doc.byPath["README.md"]) {
		t.Fatalf("README not folded")
	}
	if err := tt.Click("标记 src/app.ts 为已看"); err != nil {
		t.Fatalf("viewed click: %v", err)
	}
	if m.viewedCount(s) != 1 || !m.isFolded(s, s.doc.byPath["src/app.ts"]) || !tt.HasText("[x] 已看") {
		t.Fatalf("viewed state wrong: count=%d texts=%q", m.viewedCount(s), tt.Texts())
	}
	if !tt.HasText("已看 1/7") {
		t.Fatalf("viewed count text missing: %q", tt.Texts())
	}
	// Marking viewed again unmarks and unfolds.
	if err := tt.Click("取消 src/app.ts 的已看"); err != nil {
		t.Fatalf("unview click: %v", err)
	}
	if m.viewedCount(s) != 0 || m.isFolded(s, s.doc.byPath["src/app.ts"]) {
		t.Fatalf("unview left file folded: count=%d", m.viewedCount(s))
	}

	// All changes compares the session base against the working tree.
	if err := tt.Click("main → 未提交的改动"); err != nil {
		t.Fatalf("open scope menu: %v", err)
	}
	if !tt.HasText("全部改动") || !tt.HasText("已提交的改动") {
		t.Fatalf("scope menu items missing: %q", tt.Texts())
	}
	if err := tt.Click("全部改动"); err != nil {
		t.Fatalf("pick scope: %v", err)
	}
	tt.Frame()
	if fb.last("diff.file").args["scope"] != "task" || !tt.HasText("main → 全部改动") {
		t.Fatalf("all scope args = %+v texts=%q", fb.last("diff.file").args, tt.Texts())
	}
	if s.doc.kind != "diff" || len(s.doc.blocks) != 8 || !tt.HasText("8 个文件") {
		t.Fatalf("all scope doc = %+v", s.doc.kind)
	}
	s.scope.Set(scopeCommitted)
	tt.Frame()
	if fb.last("diff.file").args["scope"] != "branch" || len(s.doc.blocks) != 1 {
		t.Fatalf("committed scope args=%+v blocks=%d", fb.last("diff.file").args, len(s.doc.blocks))
	}

	// Ignore whitespace and fold all.
	if err := tt.Click("ws"); err != nil {
		t.Fatal(err)
	}
	if !argBool(fb.last("diff.file").args, "ignoreWhitespace") {
		t.Fatalf("ignoreWhitespace not sent: %+v", fb.last("diff.file").args)
	}
	if err := tt.Click("全部折叠"); err != nil {
		t.Fatal(err)
	}
	if !m.allFolded(s) {
		t.Fatalf("fold all did nothing")
	}
	if err := tt.Click("全部展开"); err != nil {
		t.Fatal(err)
	}
	if m.allFolded(s) {
		t.Fatalf("unfold all did nothing")
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Errorf("untracked reads: %v", u)
	}
	if w := tt.OwnedWrites(); len(w) > 0 {
		t.Errorf("writes in view or effect: %v", w)
	}
}

func TestChangesPanelLiveErrorsAndSessions(t *testing.T) {
	fb := newFake()
	fb.files = []string{"a.go", "b.go"}
	one := 1
	fb.base = "main"
	fb.rows = []diffFileRow{{Path: "a.go", Status: "M", Added: &one, Scope: "working"}}
	fb.docFn = func(task, scope string, _ map[string]any) previewReply {
		if task == "t2" {
			return previewReply{Kind: "diff", Text: sampleDiff("t2.go")}
		}
		if scope == "turn" {
			return previewReply{}
		}
		return previewReply{Kind: "diff", Text: sampleDiff("a.go") + "diff --git a/large.bin b/large.bin\nnew file mode 100644\nText not shown\n"}
	}
	app, m := testModel(t, fb)
	tt := ui.NewTester(func() { view(app, m, panelChanges) }, 420, 760)
	s := m.session("t1")
	if s.doc.kind != "diff" || len(s.doc.blocks) != 2 {
		t.Fatalf("t1 doc = %q blocks %d", s.doc.kind, len(s.doc.blocks))
	}
	if !tt.HasText("有 1 个文件只列出名字，打开文件可以看内容。") {
		t.Fatalf("listed-only hint missing: %q", tt.Texts())
	}

	// A failing document request shows the error, and the poll retries it.
	fb.docFn = func(_, _ string, _ map[string]any) previewReply {
		return previewReply{}
	}
	fb.fail["diff.file"] = errors.New("diff failed")
	fb.rows = []diffFileRow{{Path: "a.go", Status: "M", Added: &one, Scope: "working"}, {Path: "b.go", Status: "M", Added: &one, Scope: "working"}}
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Label: "One", UpdatedAt: "2"}, {ID: "t2", Label: "Two", UpdatedAt: "1"}})
	tt.Frame()
	tt.Advance(600 * time.Millisecond)
	if s.doc.kind != "error" || !tt.HasText("diff failed") {
		t.Fatalf("error doc = %q texts=%q", s.doc.kind, tt.Texts())
	}
	delete(fb.fail, "diff.file")
	fb.docFn = func(_, _ string, _ map[string]any) previewReply { return previewReply{Kind: "empty"} }
	tt.Advance(3200 * time.Millisecond)
	if s.doc.kind != "empty" || !tt.HasText("没有变更") {
		t.Fatalf("poll retry did not recover: %q texts=%q", s.doc.kind, tt.Texts())
	}

	// Turn scope without checkpoints shows the explanation.
	fb.docFn = func(task, scope string, _ map[string]any) previewReply {
		if task == "t2" {
			return previewReply{Kind: "diff", Text: sampleDiff("t2.go")}
		}
		return previewReply{Kind: "diff", Text: sampleDiff("a.go")}
	}
	s.turnPick = 0
	s.scope.Set(scopeTurn)
	tt.Frame()
	if fb.last("diff.file").args["scope"] != "turn" {
		t.Fatalf("turn scope args = %+v", fb.last("diff.file").args)
	}
	fb.fail["diff.file"] = &bridge.APIError{Code: "NO_CHECKPOINT", Message: "no checkpoint"}
	m.requestDoc(s, true)
	tt.Frame()
	if !tt.HasText("还没有轮次快照。引擎每轮改了文件后，Rove 会存一份。") {
		t.Fatalf("turnNone copy missing: %q", tt.Texts())
	}
	delete(fb.fail, "diff.file")

	// Each session keeps its own document.
	app.Selected.Set("t2")
	tt.Frame()
	if got := m.session("t2").doc.blocks; len(got) == 0 || got[0].path != "t2.go" {
		t.Fatalf("t2 doc = %+v", m.session("t2").doc)
	}
	app.Selected.Set("t1")
	tt.Frame()
	if got := m.session("t1").doc; got.kind != "turnNone" {
		t.Fatalf("t1 doc not kept: %+v", got)
	}

	// Not a git repository: only the placeholder, no toolbar.
	fb.fail["diff.files"] = &bridge.APIError{Code: "GIT_ERROR", Message: "fatal: not a git repository (or any of the parent directories): .git"}
	s.diffLoaded = false
	s.diffSig = ""
	s.diffNotRepo = false
	m.loadDiffFiles(s, true)
	tt.Frame()
	if !tt.HasText("这个文件夹不是 git 仓库，所以没有改动可看。") || tt.HasText("main → 未提交的改动") {
		t.Fatalf("norepo texts = %q", tt.Texts())
	}
}
