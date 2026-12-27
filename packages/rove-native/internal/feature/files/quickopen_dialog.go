package files

import (
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const (
	quickTyping  = 40 * time.Millisecond
	quickMaxRows = 100
)

var (
	quickElsewhere = regexp.MustCompile(`^(?:/|~(?:/|$)|\.\.(?:/|$))`)
	quickPlace     = regexp.MustCompile(`(?::(\d+)(?:-\d+|:\d+)?:?|#L(\d+)(?:-L?\d+)?|:)$`)
)

type browseReply struct {
	Dir   string   `json:"dir"`
	Files []string `json:"files"`
	Root  string   `json:"root"`
}

type quickState struct {
	open    *ui.Signal[bool]
	query   *ui.Signal[string]
	folders bool
	sel     int
	seq     int
	line    int
	asked   bool
	waiting bool
	enter   bool
	err     string
	hits    []findHit
	listed  map[string]browseReply
	cancel  func()
	list    *ui.ListElement[quickRow, string]
}

type quickRow struct {
	kind   string
	path   string
	open   string
	folder bool
	tag    string
}

func quickOf(sess *session) *quickState {
	if sess.find.quick == nil {
		sess.find.quick = &quickState{open: ui.NewSignal(false), query: ui.NewSignal("")}
	}
	return sess.find.quick
}

func (m *Model) openQuick(sess *session, folders bool) {
	q := quickOf(sess)
	q.folders, q.sel, q.hits, q.err, q.enter, q.asked = folders, 0, nil, "", false, false
	q.listed = map[string]browseReply{}
	q.query.Set("")
	q.open.Set(true)
}

func requestQuick(app *state.App, want int) {
	id := app.Selected.Peek()
	if id == "" {
		return
	}
	m := modelFor(app)
	sess := m.session(id)
	sess.find.want = want
	app.Page.Set("")
	app.RightPanel.Set("files")
	m.bump(sess)
}

func parseQuickQuery(raw string) (text string, line int) {
	text = strings.TrimPrefix(strings.TrimSpace(raw), "./")
	at := quickPlace.FindStringSubmatchIndex(text)
	if at == nil {
		return text, 0
	}
	for _, g := range []int{2, 4} {
		if at[g] >= 0 {
			line, _ = strconv.Atoi(text[at[g]:at[g+1]])
		}
	}
	return text[:at[0]], line
}

func splitFolderQuery(text string, folders bool) (dir, rest string, ok bool) {
	if !folders && !quickElsewhere.MatchString(text) {
		return "", "", false
	}
	if text == "~" || text == ".." {
		return text, "", true
	}
	cut := strings.LastIndexByte(text, '/') + 1
	if cut == 0 {
		return ".", text, true
	}
	return text[:cut], text[cut:], true
}

func (m *Model) quickAsk(sess *session) {
	q := quickOf(sess)
	q.seq++
	seq := q.seq
	if q.cancel != nil {
		q.cancel()
		q.cancel = nil
	}
	text, line := parseQuickQuery(q.query.Peek())
	q.line, q.sel, q.err, q.enter = line, 0, "", false
	id := sess.id
	arrived := func(err error) bool {
		if q.seq != seq {
			return false
		}
		q.waiting = false
		if err != nil {
			q.err, q.hits = kit.ErrorText(err), nil
		}
		return true
	}
	finish := func() {
		m.bump(sess)
		if q.enter && !q.waiting {
			q.enter = false
			if rows := quickRows(sess); len(rows) > 0 && rows[0].kind != "text" && strings.TrimSpace(q.query.Peek()) != "" {
				m.takeQuick(sess, rows[0])
			}
		}
	}
	if dir, _, ok := splitFolderQuery(text, q.folders); ok {
		if _, known := q.listed[dir]; known {
			q.waiting = false
			m.bump(sess)
			return
		}
		q.waiting = true
		var reply browseReply
		m.async(func() error {
			return m.do("files.browse", map[string]any{"taskId": id, "dir": dir}, &reply)
		}, func(err error) {
			if err == nil {
				q.listed[dir] = reply
			}
			if arrived(err) {
				finish()
			}
		})
		m.bump(sess)
		return
	}
	q.waiting = true
	recent := append([]string{}, sess.recent...)
	var find func(ignored bool)
	find = func(ignored bool) {
		args := map[string]any{"taskId": id, "query": text, "recent": recent, "refresh": !q.asked}
		if ignored {
			args["ignored"] = true
		}
		q.asked = true
		var reply findReply
		m.async(func() error { return m.do("files.find", args, &reply) }, func(err error) {
			if !arrived(err) {
				return
			}
			if err == nil {
				q.hits = reply.Hits
				if reply.More && !ignored {
					find(true)
				}
			}
			finish()
		})
	}
	if m.ctx != nil {
		q.cancel = m.ctx.After(quickTyping, func() { find(false) })
	} else {
		find(false)
	}
	m.bump(sess)
}

func looseMatch(name, rest string) int {
	name, rest = strings.ToLower(name), strings.ToLower(rest)
	if strings.HasPrefix(name, rest) {
		return 0
	}
	if strings.Contains(name, rest) {
		return 1
	}
	want := []rune(rest)
	i := 0
	for _, r := range name {
		if i < len(want) && r == want[i] {
			i++
		}
	}
	if i == len(want) {
		return 2
	}
	return -1
}

func folderQuickRows(listing browseReply, typed, rest string, folders bool) []quickRow {
	type ranked struct {
		row  quickRow
		rank int
	}
	var found []ranked
	for _, name := range listing.Files {
		if strings.HasPrefix(name, ".") != strings.HasPrefix(rest, ".") {
			continue
		}
		base, isDir := strings.CutSuffix(name, "/")
		if folders && !isDir {
			continue
		}
		rank := looseMatch(base, rest)
		if rank < 0 {
			continue
		}
		row := quickRow{kind: "file", path: base, folder: isDir}
		switch {
		case isDir && typed == ".":
			row.open = base + "/"
		case isDir:
			row.open = strings.TrimSuffix(typed, "/") + "/" + base + "/"
		default:
			row.open = underRoot(listing.Root, strings.TrimSuffix(listing.Dir, "/")+"/"+base)
		}
		found = append(found, ranked{row, rank})
	}
	slices.SortStableFunc(found, func(a, b ranked) int {
		if a.rank != b.rank {
			return a.rank - b.rank
		}
		if a.row.folder != b.row.folder {
			if a.row.folder {
				return -1
			}
			return 1
		}
		return 0
	})
	out := make([]quickRow, 0, min(len(found), quickMaxRows))
	for _, f := range found[:min(len(found), quickMaxRows)] {
		out = append(out, f.row)
	}
	return out
}

func quickRows(sess *session) []quickRow {
	q := quickOf(sess)
	raw := q.query.Peek()
	text, _ := parseQuickQuery(raw)
	var rows []quickRow
	if q.folders && raw == "" {
		rows = append(rows, quickRow{kind: "session"})
	}
	dir, rest, split := splitFolderQuery(text, q.folders)
	switch {
	case q.err != "":
	case split:
		if listing, ok := q.listed[dir]; ok {
			if q.folders && raw != "" && rest == "" {
				rows = append(rows, quickRow{kind: "use", path: listing.Dir})
			}
			rows = append(rows, folderQuickRows(listing, dir, rest, q.folders)...)
		}
	default:
		for _, h := range q.hits {
			row := quickRow{kind: "file", path: h.Path, open: h.Path}
			if h.Changed {
				row.tag = "files.changedTag"
			} else if h.Recent {
				row.tag = "files.recent"
			}
			rows = append(rows, row)
		}
		if len(rows) == 0 && !q.waiting && strings.TrimSpace(raw) != "" {
			rows = append(rows, quickRow{kind: "text", path: strings.TrimSpace(raw)})
		}
	}
	return rows
}

func (m *Model) takeQuick(sess *session, row quickRow) {
	q := quickOf(sess)
	if row.folder {
		q.query.Set(row.open)
		return
	}
	q.open.Set(false)
	switch row.kind {
	case "file":
		m.openFileAtLine(sess, row.open, q.line)
	case "text":
		sess.find.dir = ""
		sess.find.want = wantSearch
		sess.query.Set(row.path)
		m.askSearch(sess, searchTyping, false, false)
	case "use", "session":
		sess.find.dir = row.path
		sess.find.want = wantSearch
		m.askSearch(sess, 0, false, false)
	}
}

func quickRowLabel(row quickRow) string {
	switch row.kind {
	case "session":
		return i18n.T("files.searchThisSession")
	case "use":
		return fmt.Sprintf(i18n.T("files.useFolder"), row.path)
	case "text":
		return fmt.Sprintf(i18n.T("files.searchInText"), row.path)
	}
	return row.path
}

func (m *Model) quickKey(sess *session, k ui.TextKey) bool {
	q := quickOf(sess)
	if k.Mods != 0 {
		return false
	}
	rows := quickRows(sess)
	n := len(rows)
	move := func(by int) {
		if n > 0 {
			q.sel = (q.sel + by + n) % n
			if q.list != nil {
				q.list.Reveal(q.sel, 0, 28)
			}
			m.bump(sess)
		}
	}
	switch k.Key {
	case ui.KeyDown:
		move(1)
	case ui.KeyUp:
		move(-1)
	case ui.KeyEnter:
		if q.waiting {
			q.enter = true
		} else if q.sel < n {
			m.takeQuick(sess, rows[q.sel])
		}
	case ui.KeyTab:
		if q.waiting || q.sel >= n || !rows[q.sel].folder {
			return false
		}
		m.takeQuick(sess, rows[q.sel])
	default:
		return false
	}
	return true
}

func quickDialog(app *state.App, m *Model, sess *session) {
	q := quickOf(sess)
	sz := kit.Type(app)
	size := ui.Current().Size()
	title := func() string {
		sess.rev.Get()
		if q.folders {
			return i18n.T("files.folderTitle")
		}
		return i18n.T("files.quickOpenTitle")
	}
	ui.DialogBase(q.open, func(backdrop, panel ui.Element) {
		backdrop.Style(
			s.Align(s.Center), s.Justify(s.Start), s.Padding(24),
			s.PaddingTop(func() float32 { return size.Peek().Height * 0.12 }),
			s.Background(s.RGBA(0, 0, 0, 0.4)),
		)
		panel.Label(title).Style(
			kit.Panel(app, 620), s.MaxWidth(s.Percent(100)), s.Padding(16), s.Gap(8),
			s.Shadow(s.BoxShadow{Y: 12, Blur: 40, Color: s.RGBA(0, 0, 0, 0.25)}),
		)
		ui.Watch(q.query.Get, func(_, _ string) { m.quickAsk(sess) })
		ui.Text(title).Style(
			s.FontSize(sz.Display), s.FontWeight(s.Semibold),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		input := ui.TextInput(q.query)
		input.Placeholder(func() string {
			sess.rev.Get()
			if q.folders {
				return i18n.T("files.folderHint")
			}
			return i18n.T("files.quickOpenHint")
		}).OnTextKey(func(k ui.TextKey) bool { return m.quickKey(sess, k) })
		input.Key("files-quick-input").Label(title).Style(
			s.Width(s.Fill), s.Height(32), s.Padding(0, 8), s.Background(s.Transparent),
			s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.FontSize(sz.Body), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			s.PlaceholderColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		input.Focus()
		ui.Show(func() bool { sess.rev.Get(); return q.err != "" }, func() {
			errorRow(app, func() string { sess.rev.Get(); return q.err }, func() {}, "files-quick-error", 4, 8, 4, 8, false)
		}, func() {})
		ui.Show(func() bool { sess.rev.Get(); return q.waiting && len(quickRows(sess)) == 0 }, func() {
			pendingRows(app, 5, 28, 0, 8, 0, 8)
		}, func() {})
		ui.Show(func() bool {
			sess.rev.Get()
			return !q.waiting && q.err == "" && len(q.hits) == 0 && !q.folders && q.query.Get() == ""
		}, func() {
			placeholderLine(app, func() string { return i18n.T("files.noRecent") })
		}, func() {})
		ui.Show(func() bool {
			sess.rev.Get()
			rows := quickRows(sess)
			return !q.waiting && q.err == "" && q.query.Get() != "" && (len(rows) == 0 || rows[0].kind == "text")
		}, func() {
			placeholderLine(app, func() string { return i18n.T("files.noMatches") })
		}, func() {})
		q.list = ui.List(func() []quickRow {
			sess.rev.Get()
			return quickRows(sess)
		}, func(r quickRow) string { return r.kind + ":" + r.open + r.path }, func(r quickRow, _ ui.ListRow) {
			quickRowView(app, m, sess, r)
		}).RowHeight(28).Overscan(6).Label(title)
		q.list.Style(s.Width(s.Fill), s.Height(func() float32 {
			sess.rev.Get()
			return float32(min(len(quickRows(sess)), 12)) * 28
		}))
	})
}

func quickRowView(app *state.App, m *Model, sess *session, r quickRow) {
	q := quickOf(sess)
	sz := kit.Type(app)
	name, dir := r.path, ""
	if r.kind == "file" {
		name, dir = splitPath(r.path)
		if r.folder {
			name += "/"
		} else if rows := quickRows(sess); q.line > 0 && q.sel < len(rows) && rows[q.sel] == r {
			name += ":" + strconv.Itoa(q.line)
		}
	}
	hoverRow(app, func() bool {
		sess.rev.Get()
		rows := quickRows(sess)
		return q.sel < len(rows) && rows[q.sel] == r
	}).
		Style(s.Height(28), s.Gap(8), s.Padding(0, 8)).
		Key("files-quick:" + r.kind + ":" + r.open + r.path).
		Role(ui.RoleButton).
		Label(func() string { return quickRowLabel(r) }).
		Tooltip(r.open).
		OnClick(func() { m.takeQuick(sess, r) }).
		Children(func() {
			query, _ := parseQuickQuery(q.query.Peek())
			var marks []bool
			if r.kind == "file" && !r.folder && q.line == 0 {
				marks = fileMatches(r.path, query)
			}
			part := func(shown string, from int, fallback func() string) ui.Element {
				text := []rune(shown)
				if marks == nil || from+len(text) > len(marks) {
					return ui.Text(fallback)
				}
				return ui.RichText(func() {
					ui.Spans(func() []ui.Span { return markedSpans(app, text, marks[from:from+len(text)]) })
				})
			}
			nameFrom := 0
			if dir != "" {
				nameFrom = len([]rune(dir)) + 1
			}
			part(name, nameFrom, func() string {
				if r.kind == "file" {
					return name
				}
				return quickRowLabel(r)
			}).Style(
				s.FontSize(sz.Body), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			part(dir, 0, func() string { return dir }).Style(
				s.FontSize(sz.Meta), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			if r.folder {
				icons.Icon("chevron-right").Style(s.Width(14), s.Height(14), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
			} else if r.tag != "" {
				ui.Text(func() string { return i18n.T(r.tag) }).Style(
					s.FontSize(sz.Meta), s.NoShrink(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			}
		})
}
