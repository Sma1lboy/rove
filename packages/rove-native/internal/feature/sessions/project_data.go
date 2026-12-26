package sessions

import (
	"maps"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type projectPage struct {
	repo     *ui.Signal[string]
	query    *ui.Signal[string]
	archived *ui.Signal[bool]
	cursor   *ui.Signal[int]
	picking  *ui.Signal[bool]
	chosen   *ui.Signal[map[string]bool]
	busy     *ui.Signal[bool]
}

var (
	projectMu    sync.Mutex
	projectPages = map[*state.App]*projectPage{}
)

func projectPageFor(app *state.App) *projectPage {
	projectMu.Lock()
	defer projectMu.Unlock()
	p := projectPages[app]
	if p == nil {
		p = &projectPage{
			repo:     ui.NewSignal(""),
			query:    ui.NewSignal(""),
			archived: ui.NewSignal(false),
			cursor:   ui.NewSignal(0),
			picking:  ui.NewSignal(false),
			chosen:   ui.NewSignalFunc(map[string]bool{}, maps.Equal),
			busy:     ui.NewSignal(false),
		}
		projectPages[app] = p
	}
	return p
}

func OpenProject(app *state.App, repo string) {
	projectPageFor(app).scope(repo)
	app.Page.Set("sessions")
}

func (p *projectPage) scope(repo string) {
	if repoKey(p.repo.Peek()) != repoKey(repo) {
		p.query.Set("")
	}
	p.repo.Set(repo)
	p.picking.Set(false)
	p.show(false)
}

func (p *projectPage) show(archived bool) {
	p.archived.Set(archived)
	p.cursor.Set(0)
	p.chosen.Set(map[string]bool{})
}

func (p *projectPage) cycle(repos []string, by int) {
	scopes := append([]string{""}, repos...)
	at := 0
	for i, repo := range scopes {
		if repoKey(repo) == repoKey(p.repo.Peek()) {
			at = i
			break
		}
	}
	p.scope(scopes[(at+by+len(scopes))%len(scopes)])
}

type projectRow struct {
	ID        string
	Name      string
	Branch    string
	Machine   string
	Workspace string
	At        int64
	Since     float64
	Look      Look
	Bot       bool
	Unread    bool
	Archived  bool
	Locked    bool
	Tagged    bool
}

type projectData struct {
	rows      []projectRow
	repos     []string
	label     string
	active    int
	archived  int
	searching bool
	unlisted  bool
	pending   bool
}

func (d projectData) at(cursor int) int {
	return max(0, min(cursor, len(d.rows)-1))
}

func repoKey(repo string) string {
	if strings.HasPrefix(repo, "/private/") {
		repo = strings.TrimPrefix(repo, "/private")
	}
	return strings.TrimRight(repo, "/")
}

func ungroupedTask(t state.Task) bool { return t.Kind == "dir" && t.NoProject }

func chatsAsBot(t state.Task) bool { return t.Connector == "bot" || t.Connector == "bot-chat" }

func sessionRepos(p state.Payload) []string {
	seen := map[string]bool{}
	var out []string
	for _, list := range [][]state.Task{p.Tasks, p.Archived} {
		for _, t := range list {
			key := repoKey(t.Repo)
			if t.Routine || ungroupedTask(t) || chatsAsBot(t) || key == "" || seen[key] || strings.HasPrefix(t.Repo, "ssh://") {
				continue
			}
			seen[key] = true
			out = append(out, t.Repo)
		}
	}
	return out
}

func repoLabels(repos []string) map[string]string {
	groups := make([]*bucket, len(repos))
	for i, repo := range repos {
		groups[i] = &bucket{repo: repo}
	}
	projectLabels(groups)
	out := make(map[string]string, len(groups))
	for _, g := range groups {
		out[repoKey(g.repo)] = g.label
	}
	return out
}

var (
	prURL    = regexp.MustCompile(`(?i)([^/\s]+/[^/\s]+)/pull/(\d+)`)
	prNumber = regexp.MustCompile(`^#?(\d+)$`)
)

func matchesPR(needle string, t state.Task) bool {
	prs := t.SessionPRs
	if t.PR != nil {
		prs = append([]state.TaskPR{*t.PR}, prs...)
	}
	link := prURL.FindString(needle)
	number := prNumber.FindStringSubmatch(needle)
	for _, pr := range prs {
		if link != "" {
			if strings.EqualFold(prURL.FindString(pr.URL), link) {
				return true
			}
		} else if number != nil && pr.Number > 0 && strings.HasPrefix(strconv.Itoa(pr.Number), number[1]) {
			return true
		}
	}
	return false
}

func matchesSession(needle string, t state.Task) bool {
	if needle == "" {
		return true
	}
	for _, field := range []string{t.Label, t.Title, t.Branch, t.Repo} {
		if strings.Contains(strings.ToLower(field), needle) {
			return true
		}
	}
	return matchesPR(needle, t)
}

func (p *projectPage) data(app *state.App) projectData {
	payload := app.Payload.Get()
	repo, archivedTab := p.repo.Get(), p.archived.Get()
	needle := strings.ToLower(strings.TrimSpace(p.query.Get()))
	repos := sessionRepos(payload)
	labels := repoLabels(repos)
	labelOf := func(repo string) string {
		if label := labels[repoKey(repo)]; label != "" {
			return label
		}
		return repoLabel(repo)
	}
	d := projectData{
		repos: repos, searching: needle != "", unlisted: payload.ArchivedPending(),
		label: i18n.T("sessions.allProjects"),
	}
	if repo != "" {
		d.label = labelOf(repo)
	}
	collect := func(list []state.Task, shown bool) int {
		count := 0
		for _, t := range list {
			if t.Routine || t.Deleting || repo != "" && (ungroupedTask(t) || repoKey(t.Repo) != repoKey(repo)) || !matchesSession(needle, t) {
				continue
			}
			count++
			if !shown {
				continue
			}
			row := projectRowOf(t.Row())
			row.Tagged = d.searching && t.Archived
			if repo == "" && !ungroupedTask(t) {
				row.Workspace = labelOf(t.Repo)
				if chatsAsBot(t) {
					row.Workspace = i18n.T("sessions.bots")
				}
			}
			d.rows = append(d.rows, row)
		}
		return count
	}
	d.active = collect(payload.Tasks, d.searching || !archivedTab)
	d.archived = collect(payload.Archived, d.searching || archivedTab)
	sort.SliceStable(d.rows, func(i, j int) bool { return d.rows[i].At > d.rows[j].At })
	d.pending = !app.Loaded.Get() || d.unlisted && len(d.rows) == 0 && (d.searching || archivedTab)
	return d
}

func projectRowOf(t bridge.TaskRow) projectRow {
	row := projectRow{
		ID: t.ID, Name: t.Name(), Branch: t.Branch, At: updatedStamp(t), Look: LookOf(t),
		Bot: isBotRow(t), Unread: botUnread(t), Archived: t.Archived, Locked: !canUnarchive(t),
	}
	if t.RowStatus != nil {
		row.Since = t.RowStatus.Since
	}
	if t.Machine != nil {
		row.Machine = t.Machine.Label
	}
	return row
}
