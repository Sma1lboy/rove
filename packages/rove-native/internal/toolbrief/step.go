package toolbrief

import (
	"encoding/json"
	"fmt"
	"net/url"
	"regexp"
	"slices"
	"strings"

	"rove-native/internal/i18n"
)

// Brief is a recent step in plain words.
type Brief struct {
	Name, Summary, Line string
}

type act struct{ kind, what string }

const whatChars = 60

func set(words string) map[string]bool {
	out := map[string]bool{}
	for _, w := range strings.Fields(words) {
		out[w] = true
	}
	return out
}

var (
	keywords = set("do then if elif else while until ! { sudo nohup time exec")
	setup    = set("cd pwd echo printf true false set export unset source . test [ [[ mkdir touch chmod for done fi esac case sleep which command type kill wait exit return local } date cmp id uname whoami basename dirname sort uniq cut tr column xargs shasum")
	readers  = set("cat sed head tail less bat nl wc jq awk")
	listers  = set("ls tree stat du file")
	finders  = set("rg grep ag fd find")
	managers = set("bun npm pnpm yarn pip pip3 uv brew cargo go make swift")
	testers  = set("vitest jest pytest playwright")
	prefixes = set("env exec command time nohup")
	runners  = set("bun bunx node npx tsx deno")
	scripts  = map[string]string{"python": "Python", "python3": "Python", "node": "Node", "bun": "Bun", "deno": "Deno", "ruby": "Ruby", "perl": "Perl"}

	valued    = regexp.MustCompile(`^(?:-[ABCegmtfd]|--(?:glob|type|include|exclude|max-count|context|lines|max-depth))$`)
	assign    = regexp.MustCompile(`^[A-Za-z_]\w*=`)
	redirect  = regexp.MustCompile(`^[-<>&\d]`)
	roveBin   = regexp.MustCompile(`(?:^|/)rove(?:\.(?:ts|js|mjs))?$`)
	shellName = regexp.MustCompile(`^(?:ba|z|da)?sh$`)
	shellFlag = regexp.MustCompile(`^-l?c$`)
	heredocAt = regexp.MustCompile(`<<-?\s*['"]?(\w+)['"]?[^\n]*`)
	braceVar  = regexp.MustCompile(`\$\{[^}]*\}`)
	globGroup = regexp.MustCompile(`\*\([A-Za-z.]+\)`)
	patchFile = regexp.MustCompile(`\*\*\* (?:Update|Add|Delete) File: ([^\n\\]+)`)
	urlArg    = regexp.MustCompile(`^https?:`)
	subWord   = regexp.MustCompile(`(?i)^[a-z][\w:-]*$`)
	planTool  = regexp.MustCompile(`^(?:todowrite|task(?:create|update|list|get)|update_plan)$`)
	editName  = regexp.MustCompile(`edit|write|replace|create|patch`)
)

func base(path string) string {
	path = strings.TrimRight(path, `\/`)
	return path[strings.LastIndexAny(path, `\/`)+1:]
}

func oneLine(text string) string { return cut(strings.Join(strings.Fields(text), " "), whatChars) }

func quote(text string) string {
	first, _, _ := strings.Cut(escaped.ReplaceAllString(text, "$1"), "|")
	if strings.TrimSpace(first) == "" {
		return ""
	}
	return "“" + oneLine(first) + "”"
}

func host(raw string) string {
	u, err := url.Parse(raw)
	if err != nil {
		return ""
	}
	return strings.TrimPrefix(u.Host, "www.")
}

func stripHeredocs(text string) string {
	lines := strings.Split(text, "\n")
	out := lines[:0:0]
	end := ""
	for _, l := range lines {
		if end != "" {
			if strings.TrimSpace(l) == end {
				end = ""
			}
			continue
		}
		out = append(out, l)
		if m := heredocAt.FindStringSubmatch(l); m != nil {
			end = m[1]
		}
	}
	return strings.Join(out, "\n")
}

// segments splits a shell command into its simple commands' words.
func segments(command string) [][]string {
	text := []rune(stripHeredocs(command))
	var out [][]string
	var words []string
	var word strings.Builder
	var quoted rune
	open := false
	end := func() {
		if open {
			words = append(words, word.String())
		}
		word.Reset()
		open = false
	}
	for i := 0; i < len(text); i++ {
		c := text[i]
		switch {
		case quoted != 0:
			if c == quoted {
				quoted = 0
			} else if c == '\\' && quoted == '"' && i+1 < len(text) {
				i++
				word.WriteRune(text[i])
			} else {
				word.WriteRune(c)
			}
		case c == '"' || c == '\'':
			quoted, open = c, true
		case c == '\\' && i+1 < len(text):
			i++
			word.WriteRune(text[i])
			open = true
		case c == ' ' || c == '\t' || c == '\r':
			end()
		case strings.ContainsRune(";&|\n()`", c):
			end()
			if len(words) > 0 {
				out = append(out, words)
			}
			words = nil
		default:
			word.WriteRune(c)
			open = true
		}
	}
	end()
	if len(words) > 0 {
		out = append(out, words)
	}
	return out
}

// Rove returns the words after `rove` when a command runs it.
func Rove(command string) (string, bool) {
	for _, words := range segments(command) {
		if args, ok := roveWords(words); ok {
			return oneLine(strings.Join(args, " ")), true
		}
	}
	return "", false
}

func roveWords(words []string) ([]string, bool) {
	i := 0
	for i < len(words) && (assign.MatchString(words[i]) || prefixes[words[i]]) {
		i++
	}
	if i < len(words) && runners[base(words[i])] {
		i++
		for i < len(words) && (strings.HasPrefix(words[i], "-") || words[i] == "run" || words[i] == "x") {
			i++
		}
	}
	if i < len(words) && roveBin.MatchString(words[i]) {
		return words[i+1:], true
	}
	return nil, false
}

func loose(args []string) []string {
	var out []string
	for i, w := range args {
		if !redirect.MatchString(w) && !strings.Contains(w, "$") && !(i > 0 && valued.MatchString(args[i-1])) {
			out = append(out, w)
		}
	}
	return out
}

func first(list []string) string {
	if len(list) > 0 {
		return list[0]
	}
	return ""
}

func writtenFile(args []string) string {
	for i, w := range args {
		if strings.HasPrefix(w, ">") && !strings.HasPrefix(strings.TrimLeft(w, ">"), "&") {
			target := strings.TrimLeft(w, ">")
			if target == "" && i+1 < len(args) {
				target = args[i+1]
			}
			if target == "/dev/null" {
				return ""
			}
			return target
		}
	}
	return ""
}

func segmentActs(given []string, depth int) []act {
	if args, ok := roveWords(given); ok {
		return []act{{"rove", oneLine(strings.Join(args, " "))}}
	}
	from := 0
	for from < len(given) && (keywords[given[from]] || assign.MatchString(given[from])) {
		from++
	}
	if from == len(given) {
		return nil
	}
	program, args := base(given[from]), given[from+1:]
	if shellName.MatchString(program) {
		if at := slices.IndexFunc(args, shellFlag.MatchString); at >= 0 && at+1 < len(args) {
			if depth > 2 {
				return nil
			}
			return commandActs(args[at+1], depth+1)
		}
	}
	written := ""
	switch program {
	case "tee":
		written = first(loose(args))
	case "cat", "echo", "printf":
		written = writtenFile(args)
	}
	if written != "" {
		return []act{{"edit", base(written)}}
	}
	if len(program) < 2 || setup[program] || strings.ContainsFunc(program, func(r rune) bool {
		return !(r == '_' || r == '.' || r == '+' || r == '-' || r >= '0' && r <= '9' || r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z')
	}) {
		return nil
	}
	plain := loose(args)
	var out []act
	switch {
	case readers[program]:
		if program == "sed" && slices.ContainsFunc(args, func(w string) bool { return strings.HasPrefix(w, "-i") }) {
			for _, p := range plain[min(1, len(plain)):] {
				out = append(out, act{"edit", base(p)})
			}
			return out
		}
		files := args
		if program == "sed" || program == "jq" || program == "awk" {
			files = nil
			for _, w := range args {
				if !strings.ContainsAny(w[:min(1, len(w))], "-<>&") {
					files = append(files, w)
				}
			}
			files = files[min(1, len(files)):]
		}
		for _, p := range loose(files) {
			if !strings.ContainsAny(p, "(){},;") {
				out = append(out, act{"read", base(p)})
			}
		}
		return out
	case listers[program]:
		return []act{{"list", base(first(plain))}}
	case finders[program]:
		pattern := ""
		if at := slices.IndexFunc(args, func(w string) bool { return w == "-name" || w == "-iname" || w == "-e" }); at >= 0 {
			if at+1 < len(args) {
				pattern = args[at+1]
			}
		} else if program != "find" {
			pattern = first(plain)
		}
		if pattern != "" {
			return []act{{"find", quote(pattern)}}
		}
		return []act{{"find", base(first(plain))}}
	case program == "git":
		return []act{{"git", first(plain)}}
	case program == "curl" || program == "wget":
		for _, w := range args {
			if urlArg.MatchString(w) {
				return []act{{"web", host(w)}}
			}
		}
		return []act{{"web", ""}}
	}
	if testers[program] || managers[program] && slices.ContainsFunc(plain[:min(2, len(plain))], func(w string) bool { return w == "test" || strings.HasPrefix(w, "test:") }) {
		for _, w := range plain {
			if strings.ContainsAny(w, "./") {
				return []act{{"test", base(w)}}
			}
		}
		return []act{{"test", ""}}
	}
	if managers[program] && slices.Contains([]string{"install", "add", "i", "ci", "sync"}, first(plain)) {
		what := strings.Join(plain[1:min(3, len(plain))], ", ")
		if what == "" {
			what = i18n.T("step.packages")
		}
		return []act{{"install", what}}
	}
	if language := scripts[program]; language != "" {
		for _, w := range plain {
			if at := strings.LastIndex(w, "."); at >= 0 && at+1 < len(w) && subWord.MatchString(w[at+1:]) {
				return []act{{"run", base(w)}}
			}
		}
		if slices.ContainsFunc(args, func(w string) bool { return w == "-" || w == "-c" || w == "-e" || strings.HasPrefix(w, "<<") }) {
			return []act{{"run", fmt.Sprintf(i18n.T("step.script"), language)}}
		}
	}
	sub := []string{program}
	for _, w := range plain[:min(2, len(plain))] {
		if subWord.MatchString(w) {
			sub = append(sub, w)
		}
	}
	return []act{{"run", strings.Join(sub, " ")}}
}

func patchActs(patch string) []act {
	var out []act
	for _, m := range patchFile.FindAllStringSubmatch(patch, -1) {
		out = append(out, act{"edit", base(strings.TrimSpace(m[1]))})
	}
	return out
}

func commandActs(given string, depth int) []act {
	command := globGroup.ReplaceAllString(braceVar.ReplaceAllString(given, "$$X"), "*")
	if strings.Contains(command, "*** Begin Patch") {
		return patchActs(command)
	}
	var out []act
	for _, words := range segments(command) {
		out = append(out, segmentActs(words, depth)...)
	}
	return out
}

func toolActs(name string, input json.RawMessage) []act {
	own := strings.ToLower(name)
	var script string
	if json.Unmarshal(input, &script) == nil {
		if strings.Contains(script, "*** Begin Patch") {
			return patchActs(script)
		}
		if own != "exec" {
			return nil
		}
		// ponytail: only the shell commands and patches of a codex script are worded, its web/plan calls read "a script".
		if commands, ok := ExecScript(script); ok && strings.Contains(script, "cmd") {
			return commandActs(commands, 0)
		}
		return []act{{"run", i18n.T("step.someScript")}}
	}
	fields := Fields(input)
	get := func(keys ...string) string {
		for _, k := range keys {
			if v := Str(fields[k]); strings.TrimSpace(v) != "" {
				return v
			}
		}
		return ""
	}
	if own == "wait" {
		return []act{{"wait", i18n.T("step.command")}}
	}
	if command := get("command", "cmd", "commandline"); command != "" {
		return commandActs(command, 0)
	}
	if planTool.MatchString(own) {
		todos, _ := fields["todos"].([]any)
		for _, t := range todos {
			if todo, _ := t.(map[string]any); todo["status"] == "in_progress" {
				what := Str(todo["activeForm"])
				if what == "" {
					what = Str(todo["content"])
				}
				return []act{{"plan", oneLine(what)}}
			}
		}
		return []act{{"plan", oneLine(get("subject", "activeform"))}}
	}
	switch own {
	case "skill":
		return []act{{"skill", get("skill")}}
	case "task", "agent", "spawn_agent":
		return []act{{"agent", oneLine(get("description"))}}
	}
	file := get("file_path", "path", "notebook_path", "targetfile", "absolutepath", "filepath")
	sought := get("pattern", "query", "q")
	switch {
	case strings.Contains(own, "web") && sought != "":
		return []act{{"web", quote(sought)}}
	case get("url") != "":
		return []act{{"web", host(get("url"))}}
	case sought != "":
		return []act{{"find", quote(sought)}}
	case file != "":
		kind := "read"
		if editName.MatchString(own) {
			kind = "edit"
		} else if strings.Contains(own, "image") {
			kind = "look"
		}
		return []act{{kind, base(file)}}
	}
	return nil
}

func briefOf(acts []act) (Brief, bool) {
	if len(acts) == 0 {
		return Brief{}, false
	}
	count := map[string]float64{}
	var order []string
	var changed *act
	for i, a := range acts {
		if count[a.kind] == 0 {
			order = append(order, a.kind)
		}
		if a.kind == "list" {
			count[a.kind] += 0.5
		} else {
			count[a.kind]++
		}
		if changed == nil && a.kind == "git" && slices.Contains([]string{"commit", "push", "merge", "rebase", "cherry-pick"}, a.what) {
			changed = &acts[i]
		}
	}
	slices.SortStableFunc(order, func(a, b string) int { return int(2 * (count[b] - count[a])) })
	kind := order[0]
	if changed != nil {
		kind = "git"
	}
	for _, k := range []string{"install", "test", "edit"} {
		if count[k] > 0 {
			kind = k
		}
	}
	var whats []string
	if kind == "git" && changed != nil {
		whats = []string{changed.what}
	} else {
		for _, a := range acts {
			if a.kind == kind && a.what != "" && !slices.Contains(whats, a.what) {
				whats = append(whats, a.what)
			}
		}
	}
	summary := first(whats)
	if kind == "rove" {
		return Brief{"Rove", summary, summary}, true
	}
	if len(whats) > 1 {
		summary = strings.NewReplacer("{first}", summary, "{n}", fmt.Sprint(len(whats)-1)).Replace(i18n.T("step.more"))
	}
	return named(i18n.T("step."+kind), summary), true
}

func named(name, summary string) Brief {
	line := name
	if summary != "" {
		line += " " + summary
	}
	return Brief{name, summary, line}
}

// Step words one call of the running turn.
func Step(name, callID string, input json.RawMessage, running bool) Brief {
	if own, summary, _, ok := OwnFile(name, callID, input, running, false); ok {
		return Brief{own, summary, summary}
	}
	brief, ok := briefOf(toolActs(name, input))
	said, _ := Fields(input)["description"].(string)
	shell := strings.EqualFold(name, "bash") || strings.EqualFold(name, "powershell")
	if ok && brief.Name != "Rove" && shell && said != "" {
		return Brief{brief.Name, oneLine(said), oneLine(said)}
	}
	if ok {
		return brief
	}
	plain := strings.Join(strings.FieldsFunc(strings.TrimPrefix(name, "mcp__"), func(r rune) bool { return r == '_' }), " ")
	return named(plain, "")
}
