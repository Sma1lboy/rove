package update

import (
	"regexp"
	"slices"
	"strings"
)

// Port of rove-core's release-note-clients.ts for the web client's scopes.

var (
	noteClients = []string{"ios", "web", "tui", "cli", "daemon", "android"}
	shownScopes = []string{"ios", "web", "daemon"}

	entryPrefix       = regexp.MustCompile("^([-*]\\s+(?:(?:\\[[^\\]]*\\]\\([^)]*\\)|#\\d+|`[0-9a-f]{7,40}`)\\s+)*)")
	boldClientTag     = regexp.MustCompile(`^\*\*([a-z]+(?: · [a-z]+)*)\*\*([ \t]+|$)`)
	conventionalScope = regexp.MustCompile(`^(?:feat|fix|refactor|perf|chore|docs|style|test|build|ci|revert)\(([a-z0-9_/-]+(?:\s*,\s*[a-z0-9_/-]+)*)\)!?:\s`)
	headingLine       = regexp.MustCompile(`^#{1,6}\s+(.*)$`)
	bulletLine        = regexp.MustCompile(`^[-*]\s`)
	itemLine          = regexp.MustCompile(`^\s*[-*]\s+(.*)$`)
	commitLink        = regexp.MustCompile("\\[`[0-9a-f]{7,40}`\\]\\([^)]*\\)\\s*")
	authorTail        = regexp.MustCompile(`\s+[—-]\s+\[@[^\]]+\]\([^)]*\)\s*$`)

	scopeAlias = map[string]string{
		"web": "web", "rove-web": "web", "bridge": "web", "rove-bridge": "web",
		"ios": "ios", "rove-ios": "ios", "iphone": "ios", "phone": "ios", "mobile": "ios",
		"android": "android", "rove-android": "android",
		"tui": "tui", "tui-react": "tui", "terminal": "tui",
		"cli": "cli", "api": "cli",
		"daemon": "daemon", "rove-daemon": "daemon", "pty": "daemon", "pty-host": "daemon", "orchestrator": "daemon",
	}
)

func clientTag(rest string) (names []string, length int, ok bool) {
	bold := boldClientTag.FindStringSubmatch(rest)
	if bold == nil {
		return nil, 0, false
	}
	names = strings.Split(bold[1], " · ")
	for _, n := range names {
		if !slices.Contains(noteClients, n) {
			return nil, len(bold[0]), false
		}
	}
	return names, len(bold[0]), true
}

func entryClients(line string) []string {
	prefix := entryPrefix.FindString(line)
	if prefix == "" {
		return nil
	}
	rest := line[len(prefix):]
	if boldClientTag.MatchString(rest) {
		names, _, _ := clientTag(rest)
		return names
	}
	conv := conventionalScope.FindStringSubmatch(rest)
	if conv == nil {
		return nil
	}
	var matched []string
	for _, token := range strings.FieldsFunc(conv[1], func(r rune) bool { return r == ',' || r == '/' }) {
		if c := scopeAlias[strings.ToLower(strings.TrimSpace(token))]; c != "" && !slices.Contains(matched, c) {
			matched = append(matched, c)
		}
	}
	return matched
}

func stripClientTag(line string) string {
	prefix := entryPrefix.FindString(line)
	if prefix == "" {
		return line
	}
	rest := line[len(prefix):]
	if _, n, ok := clientTag(rest); ok {
		return prefix + rest[n:]
	}
	return line
}

type scopeSection struct {
	scope   string
	entries []string
}

type bumpGroup struct {
	heading  string
	sections []scopeSection
}

type grouped struct {
	preface              string
	own, other           []bumpGroup
	ownCount, otherCount int
	scoped               bool
}

type entry struct {
	lines []string
	own   bool
	scope string
}

type rawSection struct {
	heading string
	headed  bool
	preface []string
	entries []*entry
}

func isPatch(h string) bool {
	h = strings.ToLower(strings.TrimSpace(h))
	return h == "patch changes" || h == "补丁更新"
}

func scopeSections(entries []*entry, own bool, order []string) (out []scopeSection) {
	for _, scope := range order {
		sec := scopeSection{scope: scope}
		for _, e := range entries {
			if e.own == own && e.scope == scope {
				sec.entries = append(sec.entries, strings.TrimRight(strings.Join(e.lines, "\n"), " \t\n"))
			}
		}
		if len(sec.entries) > 0 {
			out = append(out, sec)
		}
	}
	return out
}

func groupNotes(body string) grouped {
	ownOrder := append(slices.Clone(shownScopes), "other")
	var otherOrder []string
	for _, c := range noteClients {
		if !slices.Contains(shownScopes, c) {
			otherOrder = append(otherOrder, c)
		}
	}
	raw := []*rawSection{{}}
	for _, line := range strings.Split(strings.ReplaceAll(body, "\r\n", "\n"), "\n") {
		sec := raw[len(raw)-1]
		if h := headingLine.FindStringSubmatch(line); h != nil {
			raw = append(raw, &rawSection{heading: strings.TrimSpace(h[1]), headed: true})
		} else if bulletLine.MatchString(line) {
			e := &entry{lines: []string{stripClientTag(line)}, own: true, scope: "other"}
			if clients := entryClients(line); len(clients) > 0 {
				if i := slices.IndexFunc(shownScopes, func(c string) bool { return slices.Contains(clients, c) }); i >= 0 {
					e.scope = shownScopes[i]
				} else {
					e.own, e.scope = false, clients[0]
					if j := slices.IndexFunc(otherOrder, func(c string) bool { return slices.Contains(clients, c) }); j >= 0 {
						e.scope = otherOrder[j]
					}
				}
			}
			sec.entries = append(sec.entries, e)
		} else if n := len(sec.entries); n > 0 {
			sec.entries[n-1].lines = append(sec.entries[n-1].lines, line)
		} else {
			sec.preface = append(sec.preface, line)
		}
	}

	significant := slices.ContainsFunc(raw, func(s *rawSection) bool {
		return s.headed && !isPatch(s.heading) &&
			(len(s.entries) > 0 || strings.TrimSpace(strings.Join(s.preface, "")) != "")
	})
	var g grouped
	var preface []string
	var all []*entry
	for _, s := range raw {
		all = append(all, s.entries...)
		if !s.headed || (!significant && isPatch(s.heading)) {
			if t := strings.TrimSpace(strings.Join(s.preface, "\n")); t != "" {
				preface = append(preface, t)
			}
		}
	}
	g.preface = strings.Join(preface, "\n\n")
	add := func(heading string, entries []*entry) {
		if sec := scopeSections(entries, true, ownOrder); len(sec) > 0 {
			g.own = append(g.own, bumpGroup{heading, sec})
		}
		if sec := scopeSections(entries, false, otherOrder); len(sec) > 0 {
			g.other = append(g.other, bumpGroup{heading, sec})
		}
	}
	if significant {
		for _, s := range raw {
			add(s.heading, s.entries)
		}
	} else {
		add("", all)
	}
	for _, e := range all {
		if e.own {
			g.ownCount++
		} else {
			g.otherCount++
		}
		g.scoped = g.scoped || e.scope != "other"
	}
	return g
}

// noteSource rewraps entries and drops commit links and author tails.
func noteSource(body string) string {
	type block struct{ kind, text string }
	var blocks []block
	for _, raw := range strings.Split(strings.ReplaceAll(body, "\r\n", "\n"), "\n") {
		line := strings.TrimRight(raw, " \t")
		if strings.TrimSpace(line) == "" {
			continue
		}
		if h := headingLine.FindStringSubmatch(line); h != nil {
			blocks = append(blocks, block{"heading", h[1]})
		} else if it := itemLine.FindStringSubmatch(line); it != nil {
			blocks = append(blocks, block{"item", it[1]})
		} else if n := len(blocks); n > 0 && blocks[n-1].kind != "heading" {
			blocks[n-1].text += " " + strings.TrimSpace(line)
		} else {
			blocks = append(blocks, block{"para", strings.TrimSpace(line)})
		}
	}
	var out strings.Builder
	for i, b := range blocks {
		if i > 0 {
			if b.kind == "item" && blocks[i-1].kind == "item" {
				out.WriteString("\n")
			} else {
				out.WriteString("\n\n")
			}
		}
		switch b.kind {
		case "heading":
			out.WriteString("### " + b.text)
		case "item":
			text := authorTail.ReplaceAllString(commitLink.ReplaceAllString(b.text, ""), "")
			out.WriteString("- " + strings.TrimSpace(text))
		default:
			out.WriteString(b.text)
		}
	}
	return out.String()
}
