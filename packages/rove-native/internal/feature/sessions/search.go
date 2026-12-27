package sessions

import (
	"path/filepath"
	"regexp"
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/keys"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

var (
	prURL    = regexp.MustCompile(`([^/\s]+/[^/\s]+)/pull/(\d+)`)
	prNumber = regexp.MustCompile(`^#?(\d+)$`)
)

// finder is rove-web's rail query: fuzzy words over a session's names, or a PR link or number.
type finder struct {
	query string
	prs   map[string][]state.TaskPR
}

func newFinder(query string, payload state.Payload) *finder {
	f := &finder{query: strings.TrimSpace(query), prs: map[string][]state.TaskPR{}}
	for _, t := range payload.Tasks {
		f.prs[t.ID] = taskPRs(t)
	}
	return f
}

func fuzzyMatch(query, hay string) bool {
	hay = strings.ToLower(hay)
	for _, word := range strings.Fields(strings.ToLower(query)) {
		rest := []rune(word)
		for _, r := range hay {
			if len(rest) == 0 {
				break
			}
			if r == rest[0] {
				rest = rest[1:]
			}
		}
		if len(rest) > 0 {
			return false
		}
	}
	return true
}

func (f *finder) label(label string) bool {
	return f.query == "" || (label != "" && fuzzyMatch(f.query, label))
}

func (f *finder) task(t bridge.TaskRow) bool {
	project := filepath.Base(t.Repo)
	if t.Repo == "" {
		project = ""
	}
	if isBotRow(t) || isConversationRow(t) {
		project = i18n.Peek("sessions.bots")
	}
	for _, field := range []string{t.Name(), t.Title, t.Branch, project} {
		if field != "" && fuzzyMatch(f.query, field) {
			return true
		}
	}
	return f.pr(f.prs[t.ID])
}

func (f *finder) pr(prs []state.TaskPR) bool {
	if link := prURL.FindString(f.query); link != "" {
		for _, pr := range prs {
			if strings.EqualFold(prURL.FindString(pr.URL), link) {
				return true
			}
		}
		return false
	}
	digits := prNumber.FindStringSubmatch(f.query)
	if digits == nil {
		return false
	}
	for _, pr := range prs {
		if pr.Number != 0 && strings.HasPrefix(strconv.Itoa(pr.Number), digits[1]) {
			return true
		}
	}
	return false
}

func (r *rail) openSearch() {
	r.moving.Set(false)
	r.picked.Clear()
	r.keyed.Set(true)
	r.query.Set("")
	r.searching.Set(true)
	r.cursor.Set("")
	r.firstStop()
}

func (r *rail) firstStop() {
	if stops := r.stops(); len(stops) > 0 {
		r.cursor.Set(stops[0].Key)
		r.scrollTo(stops[0].Key)
	}
}

func (r *rail) closeSearch() {
	r.searching.Set(false)
	r.query.Set("")
	keys.FocusSurface(r.app, keys.SurfaceSidebar)
}

func (r *rail) searchKey(key ui.Key, stops []Item, at int) bool {
	switch key {
	case ui.KeyEscape:
		r.closeSearch()
	case ui.KeyEnter:
		if at < len(stops) {
			r.open(stops[at])
		}
		r.closeSearch()
	case ui.KeyDown:
		r.moveTo(stops, at+1)
	case ui.KeyUp:
		r.moveTo(stops, at-1)
	default:
		return false
	}
	return true
}

// total counts every row a search could reach: folded projects open, folded sessions still folded.
func (r *rail) total() int {
	folds := map[string]bool{}
	for k, v := range r.a.collapsed.Get() {
		if strings.HasPrefix(k, "t:") {
			folds[k] = v
		}
	}
	mode := modesFor(r.app)
	rows := buildFold(r.app.Tasks.Get(), nil, folds, mode.sort, mode.group, false, "", nil)
	n := 0
	for _, it := range withSplitPanes(rows, r.app, r.reg) {
		if it.Kind != KindGroup {
			n++
		}
	}
	return n
}

// chipRow is the mono line above the list that search and move mode share.
func chipRow(app *state.App, mark string, body func()) {
	sz := kit.Type(app)
	ui.Row().Style(s.Width(s.Fill), s.Padding(0, 16, 8, 16), s.Gap(4), s.Align(s.Center), s.NoShrink(true)).Children(func() {
		ui.Text(mark).Style(
			s.Font("monospace"), s.FontSize(sz.Meta()), s.NoShrink(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
		)
		body()
	})
}

func chipNote(app *state.App, text func() string) {
	ui.Text(text).Style(
		s.Font("monospace"), s.FontSize(kit.Type(app).Meta()), s.SingleLine(true), s.MarginLeft(4), s.Shrink(1), s.MinWidth(0),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func (r *rail) searchChip() {
	app := r.app
	chipRow(app, "/", func() {
		input := ui.TextInput(r.query)
		input.Placeholder(func() string { return i18n.T("sessions.searchPlaceholder") }).
			OnChange(func() {
				r.cursor.Set("")
				r.firstStop()
			}).
			OnSubmit(func() {
				stops := r.stops()
				r.searchKey(ui.KeyEnter, stops, r.at(stops))
			}).
			Style(
				s.Grow(1), s.MinWidth(0), s.Height(18), s.Padding(0), s.BorderWidth(0), s.Background(s.Transparent),
				s.Font("monospace"), s.FontSize(kit.Type(app).Meta()),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		input.Key("sessions-search").Label(func() string { return i18n.T("sessions.searchPlaceholder") }).
			OnKey(func(ev ui.KeyEvent) bool {
				if ev.Mods != 0 || ev.Key == ui.KeyEnter {
					return false
				}
				stops := r.stops()
				return r.searchKey(ev.Key, stops, r.at(stops))
			}).AutoFocus()
		ui.Show(func() bool { return r.query.Get() != "" }, func() {
			chipNote(app, func() string { return strconv.Itoa(len(r.stops())) + "/" + strconv.Itoa(r.total()) })
		}, func() {})
	})
}
