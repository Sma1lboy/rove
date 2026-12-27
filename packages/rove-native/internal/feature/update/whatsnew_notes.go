package update

import (
	"regexp"
	"slices"
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

var (
	noteClients  = []string{"web", "tui", "ios", "android", "cli", "daemon"}
	ownClients   = []string{"ios", "web", "daemon"}
	otherClients = []string{"tui", "cli", "android"}

	entryLine    = regexp.MustCompile(`^[-*]\s`)
	entryPrefix  = regexp.MustCompile("^([-*]\\s+(?:(?:\\[[^\\]]*\\]\\([^)]*\\)|#\\d+|`[0-9a-f]{7,40}`)\\s+)*)")
	boldTag      = regexp.MustCompile(`^\*\*([a-z]+(?: · [a-z]+)*)\*\*([ \t]+|$)`)
	conventional = regexp.MustCompile(`^(?:feat|fix|refactor|perf|chore|docs|style|test|build|ci|revert)\(([a-z0-9_/-]+(?:\s*,\s*[a-z0-9_/-]+)*)\)!?:\s`)
	headingLine  = regexp.MustCompile(`^#{1,6}\s+(.*)$`)
	itemLine     = regexp.MustCompile(`^\s*[-*]\s+(.*)$`)
	commitLink   = regexp.MustCompile("\\[`[0-9a-f]{7,40}`\\]\\([^)]*\\)\\s*")
	authorTail   = regexp.MustCompile(`\s+[—-]\s+\[@[^\]]+\]\([^)]*\)\s*$`)
)

var scopeAlias = map[string]string{
	"web": "web", "rove-web": "web", "bridge": "web", "rove-bridge": "web",
	"ios": "ios", "rove-ios": "ios", "iphone": "ios", "phone": "ios", "mobile": "ios",
	"android": "android", "rove-android": "android",
	"tui": "tui", "tui-react": "tui", "terminal": "tui",
	"cli": "cli", "api": "cli",
	"daemon": "daemon", "rove-daemon": "daemon", "pty": "daemon", "pty-host": "daemon", "orchestrator": "daemon",
}

type noteEntry struct {
	lines []string
	own   bool
	scope string
}

type noteSection struct {
	heading string
	titled  bool
	preface []string
	entries []*noteEntry
}

type scopeSection struct {
	scope   string
	entries []string
}

type bumpGroup struct {
	heading  string
	sections []scopeSection
}

type groupedNotes struct {
	preface             string
	own, other          []bumpGroup
	ownCount, restCount int
	scoped              bool
}

func classifyEntry(line string) (string, bool, string) {
	prefix := entryPrefix.FindString(line)
	if prefix == "" {
		return line, true, "other"
	}
	rest := line[len(prefix):]
	var clients []string
	if b := boldTag.FindStringSubmatch(rest); b != nil {
		names := strings.Split(b[1], " · ")
		if !slices.ContainsFunc(names, func(n string) bool { return !slices.Contains(noteClients, n) }) {
			clients = names
			line = prefix + rest[len(b[0]):]
		}
	} else if c := conventional.FindStringSubmatch(rest); c != nil {
		for _, token := range strings.FieldsFunc(c[1], func(r rune) bool { return r == ',' || r == '/' }) {
			if m := scopeAlias[strings.TrimSpace(token)]; m != "" {
				clients = append(clients, m)
			}
		}
	}
	if len(clients) == 0 {
		return line, true, "other"
	}
	for _, c := range ownClients {
		if slices.Contains(clients, c) {
			return line, true, c
		}
	}
	for _, c := range otherClients {
		if slices.Contains(clients, c) {
			return line, false, c
		}
	}
	return line, false, clients[0]
}

func scopeSections(entries []*noteEntry, own bool) ([]scopeSection, int) {
	order := otherClients
	if own {
		order = append(append([]string{}, ownClients...), "other")
	}
	var out []scopeSection
	count := 0
	for _, scope := range order {
		sec := scopeSection{scope: scope}
		for _, e := range entries {
			if e.own == own && e.scope == scope {
				sec.entries = append(sec.entries, strings.TrimRight(strings.Join(e.lines, "\n"), " \t\n"))
			}
		}
		if len(sec.entries) > 0 {
			out = append(out, sec)
			count += len(sec.entries)
		}
	}
	return out, count
}

func groupReleaseNotes(body string) groupedNotes {
	sections := []*noteSection{{}}
	for _, line := range strings.Split(strings.ReplaceAll(body, "\r\n", "\n"), "\n") {
		cur := sections[len(sections)-1]
		if h := headingLine.FindStringSubmatch(line); h != nil {
			sections = append(sections, &noteSection{heading: strings.TrimSpace(h[1]), titled: true})
		} else if entryLine.MatchString(line) {
			text, own, scope := classifyEntry(line)
			cur.entries = append(cur.entries, &noteEntry{lines: []string{text}, own: own, scope: scope})
		} else if n := len(cur.entries); n > 0 {
			cur.entries[n-1].lines = append(cur.entries[n-1].lines, line)
		} else {
			cur.preface = append(cur.preface, line)
		}
	}
	patch := func(sec *noteSection) bool {
		h := strings.ToLower(sec.heading)
		return h == "patch changes" || h == "补丁更新"
	}
	significant := slices.ContainsFunc(sections, func(sec *noteSection) bool {
		return sec.titled && !patch(sec) && (len(sec.entries) > 0 || strings.TrimSpace(strings.Join(sec.preface, "")) != "")
	})
	var out groupedNotes
	var preface []string
	var all []*noteEntry
	for _, sec := range sections {
		if !sec.titled || (!significant && patch(sec)) {
			if p := strings.TrimSpace(strings.Join(sec.preface, "\n")); p != "" {
				preface = append(preface, p)
			}
		}
		all = append(all, sec.entries...)
	}
	out.preface = strings.Join(preface, "\n\n")
	add := func(heading string, entries []*noteEntry) {
		for _, own := range []bool{true, false} {
			secs, n := scopeSections(entries, own)
			if n == 0 {
				continue
			}
			out.scoped = out.scoped || slices.ContainsFunc(secs, func(x scopeSection) bool { return x.scope != "other" })
			if own {
				out.own = append(out.own, bumpGroup{heading, secs})
				out.ownCount += n
			} else {
				out.other = append(out.other, bumpGroup{heading, secs})
				out.restCount += n
			}
		}
	}
	if !significant {
		add("", all)
		return out
	}
	for _, sec := range sections {
		add(sec.heading, sec.entries)
	}
	return out
}

func releaseNoteSource(body string) string {
	type block struct {
		kind byte
		text string
	}
	var blocks []block
	for _, raw := range strings.Split(body, "\n") {
		line := strings.TrimRight(raw, " \t\r")
		switch {
		case strings.TrimSpace(line) == "":
		case headingLine.MatchString(line):
			blocks = append(blocks, block{'h', headingLine.FindStringSubmatch(line)[1]})
		case itemLine.MatchString(line):
			blocks = append(blocks, block{'i', itemLine.FindStringSubmatch(line)[1]})
		case len(blocks) > 0 && blocks[len(blocks)-1].kind != 'h':
			blocks[len(blocks)-1].text += " " + strings.TrimSpace(line)
		default:
			blocks = append(blocks, block{'p', strings.TrimSpace(line)})
		}
	}
	var out strings.Builder
	for i, b := range blocks {
		if i > 0 {
			out.WriteString("\n")
			if b.kind != 'i' || blocks[i-1].kind != 'i' {
				out.WriteString("\n")
			}
		}
		switch b.kind {
		case 'h':
			out.WriteString("### " + b.text)
		case 'i':
			out.WriteString("- " + strings.TrimSpace(authorTail.ReplaceAllString(commitLink.ReplaceAllString(b.text, ""), "")))
		default:
			out.WriteString(b.text)
		}
	}
	return out.String()
}

func releaseNotesView(app *state.App, sz theme.TypeScale, body string) {
	notes := groupReleaseNotes(body)
	opened := ui.NewSignal(notes.ownCount == 0)
	ui.Column().Style(s.Width(s.Fill), s.NoShrink(true)).Children(func() {
		if notes.preface != "" {
			releaseMarkdown(app, sz, notes.preface)
		}
		bumpGroups(app, sz, notes.own, notes.scoped)
		if notes.restCount == 0 {
			return
		}
		toggle := ui.ButtonBase().Key("release-notes-other").OnClick(func() { opened.Set(!opened.Peek()) })
		toggle.Style(s.Width(s.Fill), s.MarginTop(16), s.Padding(4, 0), s.Gap(4), s.Align(s.Center), s.Cursor(s.CursorPointer)).Children(func() {
			color := func() s.Color { return app.Palette.Get().Muted }
			ui.Dynamic(func() {
				name := "chevron-right"
				if opened.Get() {
					name = "chevron-down"
				}
				icons.Icon(name).Style(s.Width(12), s.Height(12), s.TextColor(color))
			})
			ui.Text(func() string {
				return strings.Replace(i18n.T("whatsnew.otherClients"), "{count}", strconv.Itoa(notes.restCount), 1)
			}).Style(s.FontSize(sz.Meta), s.TextColor(color))
		})
		ui.Show(opened.Get, func() {
			ui.Column().Style(s.Width(s.Fill), s.MarginTop(8)).Children(func() {
				bumpGroups(app, sz, notes.other, notes.scoped)
			})
		}, func() {})
	})
}

func releaseMarkdown(app *state.App, sz theme.TypeScale, source string) {
	opts := notesMD(app, sz.Body())
	opts.Theme.LineHeight = 1.55
	markdown.View(func() string { return source }, opts)
}

func bumpGroups(app *state.App, sz theme.TypeScale, groups []bumpGroup, scoped bool) {
	for i, g := range groups {
		top := float32(0)
		if g.heading != "" && i > 0 {
			top = 20
		}
		ui.Column().Style(s.Width(s.Fill), s.MarginTop(top)).Children(func() {
			if g.heading != "" {
				ui.Text(g.heading).Style(
					s.FontSize(sz.Body), s.FontWeight(s.Semibold), s.MarginBottom(8),
					s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
				)
			}
			for j, sec := range g.sections {
				gap := float32(0)
				if j > 0 {
					gap = 16
				}
				ui.Column().Style(s.Width(s.Fill), s.MarginTop(gap)).Children(func() {
					if scoped {
						ui.Row().Style(s.Gap(8), s.MarginBottom(8), s.Align(s.Center)).Children(func() {
							ui.Text(func() string { return i18n.T("whatsnew.scope." + sec.scope) }).Style(
								s.FontSize(sz.Meta), s.FontWeight(s.Semibold),
								s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
							)
							ui.Box().Style(
								s.Padding(0, 8), s.Radius(999),
								s.Background(func() s.Color { return app.Palette.Get().Inset }),
							).Children(func() {
								ui.Text(strconv.Itoa(len(sec.entries))).Style(s.FontSize(sz.Meta), s.TextColor(muted(app)))
							})
						})
					}
					releaseMarkdown(app, sz, releaseNoteSource(strings.Join(sec.entries, "\n\n")))
				})
			}
		})
	}
}
