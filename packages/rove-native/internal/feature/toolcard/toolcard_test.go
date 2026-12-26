package toolcard

import (
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
	"testing"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func raw(t *testing.T, v any) json.RawMessage {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func TestAliasesCoverEngines(t *testing.T) {
	names := aliasNames()
	seen := map[string]bool{}
	r := &feature.Registry{}
	Register(r)
	for _, name := range names {
		if seen[name] {
			t.Fatalf("duplicate alias %q", name)
		}
		seen[name] = true
		if _, ok := r.Tool(name); !ok {
			t.Errorf("alias %q not registered", name)
		}
	}
	if _, ok := r.Tool("mcp__any-server__any_tool"); !ok {
		t.Fatal("arbitrary mcp tool did not match the mcp prefix")
	}
	if _, ok := r.Tool("mcp__"); !ok {
		t.Fatal("mcp prefix itself is not registered")
	}
	cases := map[string]Kind{
		"Bash": kindBash, "bash": kindBash, "shell": kindBash,
		"Read": kindRead, "read": kindRead,
		"Write": kindWrite, "write": kindWrite,
		"Edit": kindEdit, "MultiEdit": kindEdit, "edit": kindEdit, "apply_patch": kindEdit,
		"Grep": kindSearch, "grep": kindSearch, "Glob": kindSearch, "glob": kindSearch,
		"WebFetch": kindWeb, "WebSearch": kindWeb, "web_search": kindWeb,
		"TodoWrite": kindTodo, "update_plan": kindTodo, "TaskCreate": kindTodo, "todo": kindTodo,
		"Task": kindAgent, "Agent": kindAgent, "task": kindAgent, "spawn_agent": kindAgent,
		"AskUserQuestion": kindAsk, "ask": kindAsk, "request_user_input": kindAsk,
		"mcp__rove__chat": kindMcp, "mcp__rove-files__read": kindMcp,
		"mcp__anything__else": kindMcp,
	}
	for name, want := range cases {
		if got := kindOf(name); got != want {
			t.Errorf("kindOf(%q) = %v, want %v", name, got, want)
		}
	}
	if mcpName("mcp__rove-files__read") != "rove-files · read" {
		t.Errorf("mcpName = %q", mcpName("mcp__rove-files__read"))
	}
}

func TestDescribeSummaries(t *testing.T) {
	i18n.Set("zh")
	cases := []struct {
		tool feature.ToolData
		want string
	}{
		{feature.ToolData{Name: "bash", Input: raw(t, map[string]any{"command": "ls -la\nfoo"})}, "ls -la"},
		{feature.ToolData{Name: "read", Input: raw(t, map[string]any{"path": "/work/app/very/long/dir/retry.ts"})}, "/work/app/very/long/dir/retry.ts"},
		{feature.ToolData{Name: "Grep", Input: raw(t, map[string]any{"pattern": "retry", "path": "src"})}, "src"},
		{feature.ToolData{Name: "Grep", Input: raw(t, map[string]any{"pattern": "retry"})}, "retry"},
		{feature.ToolData{Name: "WebSearch", Input: raw(t, map[string]any{"query": "mygo diff viewer"})}, `"mygo diff viewer"`},
		{feature.ToolData{Name: "WebFetch", Input: raw(t, map[string]any{"url": "https://www.example.com/a/b"})}, "https://www.example.com/a/b"},
		{feature.ToolData{Name: "WebFetch", Input: raw(t, map[string]any{"url": "https://example.com/cursor-paging", "prompt": "How do cursors handle deletes?"})}, "https://example.com/cursor-paging"},
		{feature.ToolData{Name: "TodoWrite", Input: raw(t, map[string]any{"todos": []any{
			map[string]any{"content": "Read files", "status": "completed"},
			map[string]any{"content": "Fix the bug", "status": "in_progress"},
		}})}, "Fix the bug"},
		{feature.ToolData{Name: "task", Input: raw(t, map[string]any{"tasks": []any{
			map[string]any{"task": "Check the render"},
			map[string]any{"task": "Check the scroll"},
		}})}, "Check the render 等 2 项"},
		{feature.ToolData{Name: "AskUserQuestion", Input: raw(t, map[string]any{"questions": []any{
			map[string]any{"question": "Ship it?"},
		}})}, "Ship it?"},
		{feature.ToolData{Name: "mcp__rove__chat", Input: raw(t, map[string]any{"message": "hello"}), Summary: "hello"}, "hello"},
	}
	for _, c := range cases {
		info := describe(c.tool)
		if info.summary != c.want {
			t.Errorf("%s summary = %q, want %q", c.tool.Name, info.summary, c.want)
		}
	}
	edit := describe(feature.ToolData{Name: "edit", Input: raw(t, map[string]any{
		"i":     "Fix",
		"input": "[src/a.go#ABCD]\nPUT 2.=2:\n+fixed\n",
	})})
	if edit.summary != "src/a.go" || !edit.file {
		t.Errorf("omp edit summary = %q file=%v", edit.summary, edit.file)
	}
}

func TestDiffSpecsAcrossEngines(t *testing.T) {
	claude := describe(feature.ToolData{Name: "Edit", Input: raw(t, map[string]any{
		"file_path": "/work/a.go", "old_string": "old line", "new_string": "new line",
	})})
	specs := diffSpecs(feature.ToolData{Name: "Edit", Input: raw(t, map[string]any{
		"file_path": "/work/a.go", "old_string": "old line", "new_string": "new line",
	})}, claude)
	if len(specs) != 1 || specs[0].Old != "old line" || specs[0].New != "new line" || specs[0].Path != "/work/a.go" {
		t.Fatalf("claude edit specs = %+v", specs)
	}

	multiInput := raw(t, map[string]any{
		"file_path": "a.go",
		"edits": []any{
			map[string]any{"old_string": "a", "new_string": "b"},
			map[string]any{"old_string": "c\nd", "new_string": "e"},
		},
	})
	multiInfo := describe(feature.ToolData{Name: "MultiEdit", Input: multiInput})
	multi := diffSpecs(feature.ToolData{Name: "MultiEdit", Input: multiInput}, multiInfo)
	if len(multi) != 2 || multi[0].Caption == "" || !strings.Contains(multi[1].Caption, "2/2") {
		t.Fatalf("multiedit = %+v", multi)
	}

	codexInput := raw(t, map[string]any{"file_path": "b.go", "old_string": "", "new_string": ""})
	codexOut := "--- a/b.go\n+++ b/b.go\n@@ -1,2 +1,2 @@\n keep\n-was\n+now\n"
	codexTool := feature.ToolData{Name: "Edit", Input: codexInput, Output: codexOut}
	codex := diffSpecs(codexTool, describe(codexTool))
	if len(codex) != 1 || codex[0].Patch == nil || len(codex[0].Patch.Hunks) != 1 {
		t.Fatalf("codex patch = %+v", codex)
	}

	writeTool := feature.ToolData{Name: "Write", Input: raw(t, map[string]any{"file_path": "c.go", "content": "one\ntwo\n"})}
	write := diffSpecs(writeTool, describe(writeTool))
	if len(write) != 1 || write[0].New != "one\ntwo\n" || write[0].Old != "" {
		t.Fatalf("write = %+v", write)
	}

	ompTool := feature.ToolData{Name: "edit", Input: raw(t, map[string]any{
		"i":     "Update",
		"input": "[src/a.go#ABCD]\nPUT 9.=10:\n+first\n+second\nCUT 12.=13\n",
	})}
	omp := diffSpecs(ompTool, describe(ompTool))
	if len(omp) != 2 || omp[0].New != "first\nsecond" || omp[0].Caption != "" || omp[1].CutRange != "12–13" {
		t.Fatalf("omp edit = %+v", omp)
	}

	atTool := feature.ToolData{Name: "edit", Input: raw(t, map[string]any{
		"i":     "Update",
		"input": "@@\u200c:open src/a.go\n@@\u200c:find\n\told := 1\n@@\u200c:rep\n\tnew := 2\n@@\u200c:find\nx\n@@\u200c:rep\ny\n",
	})}
	at := diffSpecs(atTool, describe(atTool))
	if len(at) != 2 || at[0].Path != "src/a.go" || at[0].Old != "\told := 1" || at[0].New != "\tnew := 2" ||
		at[1].Old != "x" || at[1].New != "y" || !strings.Contains(at[1].Caption, "2/2") {
		t.Fatalf("omp @@ edit = %q %+v", at[0].Old, at)
	}
}

func TestAskAnswersAndOutcomes(t *testing.T) {
	out := `Your questions have been answered: "Which one?"="Test my projects", "And how?"="Quietly". You can now continue with these answers in mind.`
	answers := askedAnswers(out)
	if answers["Which one?"] != "Test my projects" || answers["And how?"] != "Quietly" {
		t.Fatalf("answers = %#v", answers)
	}
	tool := feature.ToolData{
		Name: "AskUserQuestion",
		Input: raw(t, map[string]any{"questions": []any{
			map[string]any{"question": "Which one?"},
			map[string]any{"question": "And how?"},
		}}),
		Output: out,
	}
	info := describe(tool)
	if info.summary != "Test my projects · Quietly" {
		t.Fatalf("answered summary = %q", info.summary)
	}
	if askOutcomeOf("The user replied in their own words instead of picking an option") != askSaid {
		t.Error("said outcome missing")
	}
	if askOutcomeOf("The user dismissed the question.") != askSkipped {
		t.Error("skipped outcome missing")
	}
}

func testApp(t *testing.T) *state.App {
	t.Helper()
	i18n.Set("zh")
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	t.Cleanup(app.Close)
	app.Conn.Set(state.Conn{Status: state.Open})
	app.Selected.Set("t1")
	return app
}

func TestCardToggleHoldsTranscriptPlace(t *testing.T) {
	app := testApp(t)
	held := 0
	app.HoldPlace = func() { held++ }
	read := feature.ToolData{
		CallID: "read-hold",
		Name:   "Read",
		Input:  raw(t, map[string]any{"file_path": "/work/app/src/retry.ts"}),
		Output: "     1→export function retry() {}\n",
	}
	tt := ui.NewTester(func() { view(app, read) }, 760, 420)
	tt.Frame()
	if held != 0 {
		t.Fatalf("initial render held place %d times", held)
	}
	if err := tt.Click("Read /work/app/src/retry.ts"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if held != 1 {
		t.Fatalf("open held place %d times, want 1", held)
	}
	if err := tt.Click("Read /work/app/src/retry.ts"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if held != 2 {
		t.Fatalf("close held place %d times, want 2", held)
	}
}

func TestCardOpensAndKeepsStateAcrossRebuild(t *testing.T) {
	app := testApp(t)
	read := feature.ToolData{
		CallID: "read-1",
		Name:   "Read",
		Input:  raw(t, map[string]any{"file_path": "/work/app/src/retry.ts"}),
		Output: "     1→export function retry() {\n     2→  return 1\n     3→}\n",
	}
	sig := ui.NewSignalFunc(read, func(a, b feature.ToolData) bool { return reflect.DeepEqual(a, b) })
	tt := ui.NewTester(func() { ui.Dynamic(func() { view(app, sig.Get()) }) }, 760, 520)
	if !tt.HasText("Read") || !tt.HasText("/work/app/src/retry.ts") {
		t.Fatalf("row missing: %q", tt.Texts())
	}
	if tt.HasText("输出") {
		t.Fatalf("detail shown while collapsed: %q", tt.Texts())
	}
	if err := tt.Click("Read /work/app/src/retry.ts"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if !tt.HasText("输出") {
		t.Fatalf("detail missing after click: %q", tt.Texts())
	}

	done := read
	done.Output = "     1→export function retry() {\n     2→  return 2\n     3→}\n"
	sig.Set(done)
	tt.Frame()
	if !tt.HasText("输出") {
		t.Fatalf("detail lost after rebuild: %q", tt.Texts())
	}
	cs := cardFor(app, "read-1")
	if c := cs.texts["out"]; c == nil || !strings.Contains(c.state.Buffer.String(), "return 2") {
		t.Fatalf("cached output not refreshed: %+v", cs.texts)
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Errorf("untracked reads: %v", u)
	}
	if err := tt.Click("Read /work/app/src/retry.ts"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if tt.HasText("输出") {
		t.Fatalf("detail still shown after close: %q", tt.Texts())
	}
}

func TestStatusesAreDistinct(t *testing.T) {
	app := testApp(t)
	cases := []struct {
		tool feature.ToolData
		want string
	}{
		{feature.ToolData{CallID: "fail", Name: "Bash", Input: raw(t, map[string]any{"command": "exit 1"}), Output: "boom", Failed: true}, "失败"},
		{feature.ToolData{CallID: "decl", Name: "Bash", Input: raw(t, map[string]any{"command": "rm -rf /"}), Failed: true, Declined: true}, "已拒绝"},
		{feature.ToolData{CallID: "ask", Name: "AskUserQuestion", Input: raw(t, map[string]any{"questions": []any{map[string]any{"question": "Continue?"}}}), Running: true}, "等你回答"},
	}
	tt := ui.NewTester(func() {
		for _, c := range cases {
			view(app, c.tool)
		}
	}, 760, 520)
	texts := strings.Join(tt.Texts(), " | ")
	for _, c := range cases {
		if !strings.Contains(texts, c.want) {
			t.Errorf("status %q missing from %q", c.want, texts)
		}
	}
	run := feature.ToolData{
		CallID: "run", Name: "Bash", Input: raw(t, map[string]any{"command": "sleep 1"}),
		Running: true, At: time.Now().Add(-3 * time.Second).Format(time.RFC3339),
	}
	rt := ui.NewTester(func() { view(app, run) }, 760, 200)
	rt.Frame()
	runTexts := strings.Join(rt.Texts(), " | ")
	if strings.Contains(runTexts, "运行中…") {
		t.Fatalf("running row shows status text: %q", runTexts)
	}
	if !strings.Contains(runTexts, "3s") && !strings.Contains(runTexts, "4s") {
		t.Fatalf("running row elapsed missing: %q", runTexts)
	}
	todoLabel := describe(feature.ToolData{Name: "TodoWrite"}).label
	agentLabel := describe(feature.ToolData{Name: "Task"}).label
	if todoLabel != "TodoWrite" || agentLabel != "Task" {
		t.Fatalf("raw tool labels changed: %q %q", todoLabel, agentLabel)
	}
}

func TestPaletteChangeRefreshesOpenCard(t *testing.T) {
	app := testApp(t)
	edit := feature.ToolData{
		CallID: "edit-theme",
		Name:   "Edit",
		Input:  raw(t, map[string]any{"file_path": "a.go", "old_string": "old", "new_string": "new"}),
	}
	tt := ui.NewTester(func() { view(app, edit) }, 760, 420)
	if err := tt.Click("Edit a.go"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	cs := cardFor(app, "edit-theme")
	d := cs.diffs["diff0"]
	if d == nil {
		t.Fatal("no cached diff")
	}
	before := d.state.Theme.Background
	pals := app.Palettes.Peek()
	app.Palette.Set(pals.Light)
	tt.Frame()
	cs = cardFor(app, "edit-theme")
	d = cs.diffs["diff0"]
	if d == nil || d.state.Theme.Background == before {
		t.Fatalf("diff theme not refreshed: %+v", d)
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Errorf("untracked reads: %v", u)
	}
}

func TestAskAndTodoDetails(t *testing.T) {
	app := testApp(t)
	ask := feature.ToolData{
		CallID: "ask-1",
		Name:   "AskUserQuestion",
		Input: raw(t, map[string]any{"questions": []any{
			map[string]any{
				"question": "Which one?",
				"header":   "Pick",
				"options": []any{
					map[string]any{"label": "Test my projects", "description": "Runs the suite"},
					map[string]any{"label": "Quietly"},
				},
			},
		}}),
		Output: `Your questions have been answered: "Which one?"="Test my projects". You can now continue with these answers in mind.`,
	}
	todo := feature.ToolData{
		CallID: "todo-1",
		Name:   "TodoWrite",
		Input: raw(t, map[string]any{"todos": []any{
			map[string]any{"content": "Read files", "status": "completed"},
			map[string]any{"content": "Fix the bug", "status": "in_progress"},
		}}),
	}
	tt := ui.NewTester(func() {
		view(app, ask)
		view(app, todo)
	}, 760, 620)
	if !tt.HasText("Test my projects") {
		t.Fatalf("answered summary missing: %q", tt.Texts())
	}
	if err := tt.Click("你的回答 Test my projects"); err != nil {
		t.Fatal(err)
	}
	if err := tt.Click("TodoWrite Fix the bug"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	texts := strings.Join(tt.Texts(), " | ")
	for _, want := range []string{"Read files", "Fix the bug"} {
		if !strings.Contains(texts, want) {
			t.Errorf("%q missing from %q", want, texts)
		}
	}
	cs := cardFor(app, "ask-1")
	if c := cs.texts["ask"]; c == nil || !strings.Contains(c.state.Buffer.String(), "Which one?\n→ Test my projects") {
		t.Fatalf("ask detail text = %+v", cs.texts)
	}
	if strings.Contains(texts, "You can now continue") {
		t.Errorf("raw ask instruction shown: %q", texts)
	}
}

func TestManyCardsScrollSmoothly(t *testing.T) {
	app := testApp(t)
	const total = 400
	tools := make([]feature.ToolData, 0, total)
	for i := range total {
		switch i % 4 {
		case 0:
			tools = append(tools, feature.ToolData{
				CallID: fmt.Sprintf("c%d", i),
				Name:   "Read",
				Input:  raw(t, map[string]any{"file_path": fmt.Sprintf("/work/src/file%d.go", i)}),
				Output: fmt.Sprintf("%d→package main\n%d→// %d", 1, 2, i),
			})
		case 1:
			tools = append(tools, feature.ToolData{
				CallID: fmt.Sprintf("c%d", i),
				Name:   "Bash",
				Input:  raw(t, map[string]any{"command": fmt.Sprintf("rg -n foo file%d.go", i)}),
				Output: strings.Repeat("match\n", 200),
			})
		case 2:
			tools = append(tools, feature.ToolData{
				CallID: fmt.Sprintf("c%d", i),
				Name:   "Edit",
				Input:  raw(t, map[string]any{"file_path": "a.go", "old_string": "old", "new_string": "new"}),
			})
		default:
			tools = append(tools, feature.ToolData{
				CallID: fmt.Sprintf("c%d", i),
				Name:   "Grep",
				Input:  raw(t, map[string]any{"pattern": fmt.Sprintf("pat%d", i), "path": fmt.Sprintf("src/%d", i)}),
				Output: fmt.Sprintf("src/a.go:%d:match", i),
			})
		}
	}
	tt := ui.NewTester(func() {
		ui.List(tools, func(tool feature.ToolData) string { return tool.CallID }, func(tool feature.ToolData, _ ui.ListRow) {
			view(app, tool)
		}).Style(s.Of(s.Width(s.Fill), s.Height(s.Fill)))
	}, 900, 700)
	if made := tt.Stats().Made; made > 1200 {
		t.Errorf("first frame made %d nodes for %d cards, want virtualized", made, total)
	}
	for range 80 {
		tt.Scroll(ui.Point{X: 450, Y: 350}, 0, -300)
	}
	tt.Scroll(ui.Point{X: 450, Y: 350}, 0, 50000)
	tt.Frame()
	if !tt.HasText("src/399") {
		t.Fatalf("last card not reachable: %q", tt.Texts())
	}
}

func TestLongToolOutputExpands(t *testing.T) {
	i18n.Set("zh")
	app := testApp(t)
	lines := make([]string, 12)
	for i := range lines {
		lines[i] = fmt.Sprintf("line %d", i+1)
	}
	data := feature.ToolData{
		CallID: "long-out",
		Name:   "Bash",
		Input:  raw(t, map[string]any{"command": "seq 12"}),
		Output: strings.Join(lines, "\n"),
	}
	tt := ui.NewTester(func() { view(app, data) }, 760, 500)
	if err := tt.Click("Bash seq 12"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if !tt.HasText("… 还有 4 行") {
		t.Fatalf("long output hint missing: %q", tt.Texts())
	}
	if err := tt.Click("展开全部 12 行"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if tt.HasText("… 还有 4 行") {
		t.Fatalf("long output hint stayed after expand: %q", tt.Texts())
	}
	if !tt.HasText("收起") {
		t.Fatalf("collapse action missing: %q", tt.Texts())
	}
	if cs := cardFor(app, "long-out"); cs.texts["out"] == nil || cs.texts["out-tail"] == nil {
		t.Fatalf("expanded output buffer missing: %+v", cs.texts)
	}
	if err := tt.Click("收起"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if !tt.HasText("… 还有 4 行") {
		t.Fatalf("collapsed output hint missing: %q", tt.Texts())
	}
}
