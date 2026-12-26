package toolcard

import (
	"fmt"
	"sort"
	"strings"
	"unicode/utf8"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
)

type Kind uint8

const (
	kindUnknown Kind = iota
	kindBash
	kindRead
	kindWrite
	kindEdit
	kindSearch
	kindWeb
	kindTodo
	kindAgent
	kindAsk
	kindMcp
)

var aliasKinds = map[string]Kind{
	// Bash
	"Bash": kindBash, "bash": kindBash, "shell": kindBash, "exec": kindBash,
	"exec_command": kindBash, "local_shell": kindBash, "powershell": kindBash,
	"terminal": kindBash, "run_command": kindBash, "run_shell_command": kindBash,
	// Read
	"Read": kindRead, "read": kindRead, "read_file": kindRead, "readFile": kindRead,
	"file_read": kindRead, "view_file": kindRead, "view": kindRead, "open_file": kindRead,
	"get_file": kindRead, "fs_read": kindRead,
	// Write
	"Write": kindWrite, "write": kindWrite, "write_file": kindWrite, "writeFile": kindWrite,
	"file_write": kindWrite, "create_file": kindWrite, "save_file": kindWrite, "fs_write": kindWrite,
	// Edit
	"Edit": kindEdit, "MultiEdit": kindEdit, "edit": kindEdit, "multi_edit": kindEdit,
	"multiEdit": kindEdit, "apply_patch": kindEdit, "patch": kindEdit, "edit_file": kindEdit,
	"editFile": kindEdit, "str_replace": kindEdit, "replace_file": kindEdit,
	"replace_in_file": kindEdit, "fs_edit": kindEdit, "ast_edit": kindEdit,
	"write_patch": kindEdit, "NotebookEdit": kindEdit, "notebook_edit": kindEdit,
	// Search
	"Grep": kindSearch, "Glob": kindSearch, "grep": kindSearch, "glob": kindSearch,
	"find": kindSearch, "search": kindSearch, "file_search": kindSearch, "list_dir": kindSearch,
	"LS": kindSearch, "ls": kindSearch, "ripgrep": kindSearch, "search_files": kindSearch,
	"find_files": kindSearch, "list_files": kindSearch, "ast_grep_search": kindSearch,
	"code_search": kindSearch,
	// Web
	"WebFetch": kindWeb, "WebSearch": kindWeb, "web_search": kindWeb, "webSearch": kindWeb,
	"fetch": kindWeb, "webfetch": kindWeb, "web_fetch": kindWeb, "browser": kindWeb,
	"web": kindWeb, "web__run": kindWeb, "web.run": kindWeb, "search_web": kindWeb,
	"url_fetch": kindWeb, "read_url": kindWeb,
	// Todo
	"TodoWrite": kindTodo, "TodoRead": kindTodo, "todo": kindTodo, "todo_write": kindTodo,
	"todo_read": kindTodo, "update_plan": kindTodo, "TaskCreate": kindTodo, "TaskUpdate": kindTodo,
	"TaskList": kindTodo, "TaskGet": kindTodo, "plan": kindTodo, "set_tasks": kindTodo,
	"task_create": kindTodo, "task_update": kindTodo, "task_list": kindTodo, "task_get": kindTodo,
	// Subagents
	"Task": kindAgent, "Agent": kindAgent, "task": kindAgent, "agent": kindAgent,
	"spawn_agent": kindAgent, "subagent": kindAgent, "sub_agent": kindAgent, "delegate": kindAgent,
	"dispatch_agent": kindAgent, "wait_agent": kindAgent, "close_agent": kindAgent,
	"send_input": kindAgent, "subtask": kindAgent,
	// Questions
	"AskUserQuestion": kindAsk, "ask": kindAsk, "ask_user_question": kindAsk,
	"request_user_input": kindAsk, "question": kindAsk, "ask_user": kindAsk,
	// Concrete MCP tools Rove itself exposes (Registry matches names exactly).
	"mcp__rove__chat": kindMcp, "mcp__rove-files__read": kindMcp,
	"mcp__rove-files__write": kindMcp, "mcp__rove-files__edit": kindMcp,
}

func aliasNames() []string {
	names := make([]string, 0, len(aliasKinds))
	for name := range aliasKinds {
		names = append(names, name)
	}
	sort.Strings(names)
	return names
}

func kindOf(name string) Kind {
	if k, ok := aliasKinds[name]; ok {
		return k
	}
	if strings.HasPrefix(strings.ToLower(name), "mcp__") {
		return kindMcp
	}
	return kindUnknown
}

func displayName(raw string, k Kind) string {
	lower := strings.ToLower(raw)
	switch k {
	case kindAsk:
		return i18n.Peek("toolcard.name.ask")
	case kindTodo:
		return i18n.Peek("toolcard.name.todo")
	case kindAgent:
		return i18n.Peek("toolcard.name.agent")
	case kindMcp:
		return mcpName(raw)
	case kindBash:
		return "Bash"
	case kindRead:
		return "Read"
	case kindWrite:
		return "Write"
	case kindEdit:
		switch {
		case strings.Contains(lower, "multi"):
			return "MultiEdit"
		case strings.Contains(lower, "patch"):
			return "Patch"
		case strings.Contains(lower, "notebook"):
			return "NotebookEdit"
		}
		return "Edit"
	case kindSearch:
		switch {
		case strings.Contains(lower, "grep"):
			return "Grep"
		case strings.Contains(lower, "search"):
			return "Search"
		case lower == "ls" || strings.Contains(lower, "list") || strings.Contains(lower, "dir"):
			return "List"
		}
		return "Glob"
	case kindWeb:
		switch {
		case strings.Contains(lower, "search"):
			return "WebSearch"
		case strings.Contains(lower, "browser"):
			return "Browser"
		}
		return "WebFetch"
	}
	return raw
}

func mcpName(raw string) string {
	name := strings.TrimPrefix(raw, "mcp__")
	if i := strings.Index(name, "__"); i > 0 {
		server := name[:i]
		tool := strings.ReplaceAll(name[i+2:], "_", " ")
		if tool != "" {
			return server + " · " + tool
		}
		return server
	}
	return name
}

type toolInfo struct {
	kind      Kind
	label     string
	summary   string
	tip       string
	file      bool
	detail    bool
	raw       string
	obj       map[string]any
	questions []askQuestion
	todos     []todoItem
}

func describe(t feature.ToolData) toolInfo {
	raw, obj := parseInput(t.Input)
	k := kindOf(t.Name)
	info := toolInfo{kind: k, label: displayName(t.Name, k), raw: raw, obj: obj}
	if obj == nil {
		obj = map[string]any{}
	}
	switch k {
	case kindAsk:
		info.questions = parseQuestions(obj)
		info.summary = askSummary(info.questions, t)
		if answers := askedAnswers(t.Output); len(answers) > 0 {
			if s := answersSummary(info.questions, answers); s != "" {
				info.summary = clip(s, 96)
			}
			if !t.Failed || t.Declined {
				info.label = i18n.Peek("toolcard.name.answer")
			}
		}
		info.detail = true
	case kindTodo:
		info.todos = parseTodos(obj)
		info.summary = todoSummary(info.todos, obj, t)
		info.detail = len(info.todos) > 0 || len(obj) > 0 || raw != "" || strings.TrimSpace(t.Output) != ""
	case kindAgent:
		info.summary = agentSummary(obj, raw, t)
		info.detail = estimateDetail(obj, raw, t.Output)
	case kindBash:
		cmd := str(obj, "command", "cmd", "commandline")
		if cmd == "" {
			cmd = raw
		}
		if cmd == "" {
			cmd = t.Summary
		}
		line := firstLine(cmd)
		info.summary = clip(line, 96)
		info.tip = strings.TrimSpace(cmd)
		info.detail = strings.TrimSpace(t.Output) != "" || strings.Contains(cmd, "\n") ||
			utf8.RuneCountInString(line) > 96 || raw != ""
	case kindRead, kindWrite, kindEdit:
		p := pathOf(obj, raw)
		if p != "" {
			info.summary = clipPath(p, 72)
			info.tip = p
			info.file = true
		} else {
			info.summary = clip(t.Summary, 96)
			info.tip = t.Summary
		}
		info.detail = kindDetail(k, obj, raw, t.Output)
	case kindSearch:
		info.summary, info.file, info.tip = searchSummary(obj, raw, t)
		info.detail = strings.TrimSpace(t.Output) != ""
	case kindWeb:
		info.summary, info.tip = webSummary(obj, raw, t)
		info.detail = strings.TrimSpace(t.Output) != ""
	case kindMcp:
		info.summary = mcpSummary(obj, raw, t)
		info.tip = info.summary
		info.detail = len(obj) > 0 || raw != "" || strings.TrimSpace(t.Output) != ""
	default:
		info.summary = clip(t.Summary, 96)
		info.tip = t.Summary
		info.detail = len(obj) > 0 || strings.TrimSpace(t.Output) != ""
	}
	if info.tip == "" {
		info.tip = info.summary
	}
	return info
}

func estimateDetail(obj map[string]any, raw, output string) bool {
	return len(obj) > 0 || raw != "" || strings.TrimSpace(output) != ""
}

func kindDetail(k Kind, obj map[string]any, raw, output string) bool {
	if strings.TrimSpace(output) != "" || raw != "" {
		return true
	}
	switch k {
	case kindRead:
		return false
	case kindWrite:
		return str(obj, "content", "text", "file_text") != ""
	case kindEdit:
		if len(arrayOf(obj, "edits")) > 0 {
			return true
		}
		return str(obj, "old_string", "oldtext", "old_str", "old", "new_string", "newtext", "new_str", "new", "new_source") != ""
	}
	return len(obj) > 0
}

func answersSummary(questions []askQuestion, answers map[string]string) string {
	var picked []string
	seen := map[string]bool{}
	add := func(text string) {
		text = strings.TrimSpace(text)
		if text != "" && !seen[text] {
			seen[text] = true
			picked = append(picked, text)
		}
	}
	for _, q := range questions {
		if a, ok := answers[q.Question]; ok {
			add(a)
		}
	}
	if len(picked) == 0 {
		for _, a := range answers {
			add(a)
		}
	}
	return strings.Join(picked, " · ")
}

func askSummary(questions []askQuestion, t feature.ToolData) string {
	if len(questions) > 0 {
		q := questions[0].Question
		if q == "" {
			q = questions[0].Header
		}
		if q != "" {
			return clip(q, 96)
		}
	}
	if s := clip(t.Summary, 96); s != "" {
		return s
	}
	return clip(firstLine(t.Output), 96)
}

func agentSummary(obj map[string]any, raw string, t feature.ToolData) string {
	tasks := arrayOf(obj, "tasks", "agents", "subtasks")
	if len(tasks) > 0 {
		first := str(tasks[0], "task", "description", "prompt", "title", "text")
		if first != "" {
			if len(tasks) > 1 {
				return clip(fmt.Sprintf(i18n.Peek("toolcard.more"), first, len(tasks)), 96)
			}
			return clip(first, 96)
		}
	}
	if s := str(obj, "description", "prompt", "task", "title", "text", "instruction"); s != "" {
		return clip(firstLine(s), 96)
	}
	if s := clip(t.Summary, 96); s != "" {
		return s
	}
	return clip(firstLine(raw), 96)
}

func searchSummary(obj map[string]any, raw string, t feature.ToolData) (string, bool, string) {
	pattern := str(obj, "pattern", "query", "q", "regex", "regexp", "glob", "include")
	path := str(obj, "path", "dir", "directory", "root", "cwd")
	if pattern == "" && path != "" {
		return clipPath(path, 72), true, path
	}
	if pattern == "" {
		pattern = t.Summary
	}
	if pattern == "" {
		pattern = firstLine(raw)
	}
	summary := clip(pattern, 96)
	if pattern != "" && path != "" && path != "." && path != "/" {
		summary = clip(pattern, 56) + " · " + clipPath(path, 36)
	}
	return summary, false, summary
}

func webSummary(obj map[string]any, raw string, t feature.ToolData) (string, string) {
	if q := str(obj, "query", "q", "search", "prompt"); q != "" {
		s := `"` + clip(q, 80) + `"`
		return s, s
	}
	if rawURL := str(obj, "url", "uri", "href"); rawURL != "" {
		if host := urlHost(rawURL); host != "" {
			return host, rawURL
		}
		s := clip(rawURL, 96)
		return s, rawURL
	}
	if s := clip(t.Summary, 96); s != "" {
		return s, s
	}
	s := clip(firstLine(raw), 96)
	return s, s
}

func mcpSummary(obj map[string]any, raw string, t feature.ToolData) string {
	if s := str(obj, "query", "prompt", "message", "command", "path", "url", "name", "text"); s != "" {
		return clip(firstLine(s), 96)
	}
	if s := clip(t.Summary, 96); s != "" {
		return s
	}
	return clip(firstLine(raw), 96)
}

func cleanOutput(t feature.ToolData) string {
	return strings.TrimRight(t.Output, "\n")
}

// Todo lists

type todoItem struct {
	Text   string
	Status string
}

func parseTodos(obj map[string]any) []todoItem {
	items := arrayOf(obj, "todos", "plan", "items", "steps")
	if len(items) == 0 {
		if subject := str(obj, "subject", "description", "title", "content"); subject != "" {
			return []todoItem{{Text: subject, Status: "pending"}}
		}
		return nil
	}
	out := make([]todoItem, 0, len(items))
	for _, item := range items {
		text := str(item, "content", "task", "title", "subject", "step", "text", "description")
		if text == "" {
			continue
		}
		out = append(out, todoItem{Text: text, Status: todoStatus(str(item, "status", "state"))})
	}
	return out
}

func todoStatus(status string) string {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "completed", "complete", "done", "success", "finished":
		return "done"
	case "in_progress", "in-progress", "active", "doing", "running", "current":
		return "active"
	}
	return "pending"
}

func todoSummary(items []todoItem, obj map[string]any, t feature.ToolData) string {
	if len(items) > 0 {
		for _, item := range items {
			if item.Status == "active" {
				return clip(item.Text, 80)
			}
		}
		done := 0
		for _, item := range items {
			if item.Status == "done" {
				done++
			}
		}
		return fmt.Sprintf("%d/%d", done, len(items))
	}
	if subject := str(obj, "subject", "description", "title", "content"); subject != "" {
		return clip(subject, 96)
	}
	if id := str(obj, "taskid", "task_id", "id"); id != "" {
		status := str(obj, "status", "state")
		if status != "" {
			return clip("#"+id+" "+status, 96)
		}
		return clip("#"+id, 96)
	}
	if s := clip(t.Summary, 96); s != "" {
		return s
	}
	return clip(firstLine(t.Output), 96)
}
