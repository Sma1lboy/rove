package toolcard

import (
	"encoding/json"
	"fmt"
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

func TestToolRowsArePlainAndNeverExpand(t *testing.T) {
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
	tt.Frame()
	if !tt.HasText("Bash") || !tt.HasText("seq 12") {
		t.Fatalf("plain row missing: %q", tt.Texts())
	}
	if tt.HasText("输出") || tt.HasText("line 1") || tt.HasText("展开全部 12 行") {
		t.Fatalf("tool detail rendered in chat row: %q", tt.Texts())
	}
	if _, ok := tt.Find("Bash seq 12"); !ok {
		t.Fatalf("row label not found: %q", tt.Texts())
	}
}
