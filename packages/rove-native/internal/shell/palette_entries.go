package shell

import (
	"cmp"
	"slices"
	"strconv"
	"strings"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/feature/convsearch"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type paletteKind string

const (
	paletteTask    paletteKind = "task"
	paletteCommand paletteKind = "command"
	palettePage    paletteKind = "page"
	paletteSection paletteKind = "section"
	paletteHit     paletteKind = "hit"
	paletteNote    paletteKind = "note"
)

type paletteItem struct {
	key      string
	kind     paletteKind
	title    string
	subtitle string
	meta     string
	shortcut string
	status   *bridge.RowStatus
	archived bool
	cmd      feature.Command
	taskID   string
	pageID   string
	first    bool
	hit      convsearch.Hit
	query    string
	failed   bool
}

func (it paletteItem) selectable() bool {
	return it.kind != paletteSection && it.kind != paletteNote
}

func paletteTaskEntries(tasks []bridge.TaskRow, selectedID string, query string) (items []paletteItem, best int) {
	q := strings.ToLower(strings.TrimSpace(query))
	if q == "" {
		for _, t := range tasks {
			if t.ID == selectedID && !t.Routine && !t.Deleting && !t.Archived {
				items = append(items, taskPaletteItem(t))
				break
			}
		}
		for _, t := range tasks {
			if t.Routine || t.Deleting || t.Archived || t.ID == selectedID {
				continue
			}
			items = append(items, taskPaletteItem(t))
			if len(items) == 5 {
				break
			}
		}
		if len(items) > 0 {
			best = 1
		}
		return items, best
	}
	type scored struct {
		item  paletteItem
		score int
		at    int
	}
	hits := make([]scored, 0, len(tasks))
	for i, t := range tasks {
		if t.Routine || t.Deleting {
			continue
		}
		titleScore := paletteScore(q, t.Name())
		metaScore := paletteScore(q, t.Branch)
		if r := paletteScore(q, t.Repo); r > metaScore {
			metaScore = r
		}
		base := metaScore
		if titleScore > 0 {
			if titleScore+50 > base {
				base = titleScore + 50
			}
		}
		if base == 0 {
			continue
		}
		if t.Archived {
			base -= 200
		}
		hits = append(hits, scored{item: taskPaletteItem(t), score: base, at: i})
	}
	slices.SortStableFunc(hits, func(a, b scored) int {
		if c := cmp.Compare(b.score, a.score); c != 0 {
			return c
		}
		return a.at - b.at
	})
	if len(hits) > 8 {
		hits = hits[:8]
	}
	for _, h := range hits {
		items = append(items, h.item)
	}
	if len(hits) > 0 {
		best = hits[0].score
	}
	return items, best
}

func projectNameOf(repo string) string {
	repo = strings.TrimRight(repo, "/")
	if i := strings.LastIndex(repo, "/"); i >= 0 && i+1 < len(repo) {
		return repo[i+1:]
	}
	return repo
}

func taskPaletteItem(t bridge.TaskRow) paletteItem {
	meta := projectNameOf(t.Repo)
	if meta == "" {
		meta = t.Branch
	}
	return paletteItem{key: "task:" + t.ID, kind: paletteTask, title: t.Name(), meta: meta, status: t.RowStatus, archived: t.Archived, taskID: t.ID}
}

func palettePageItems(app *state.App, reg *feature.Registry, query string) (items []paletteItem, best int) {
	q := strings.TrimSpace(strings.ToLower(query))
	def := reg.DefaultPage()
	for _, p := range reg.Pages() {
		if p.ID == def || p.ID == "settings" || !p.VisibleFor(app) {
			continue
		}
		if (p.ID == "kanban" || p.ID == "issues") && !app.Mods.Get()[p.ID] {
			continue
		}
		title := p.ID
		if p.Title != nil && p.Title() != "" {
			title = p.Title()
		}
		if q != "" {
			sc := paletteScore(q, title)
			if sc == 0 {
				continue
			}
			if sc > best {
				best = sc
			}
		}
		items = append(items, paletteItem{key: "page:" + p.ID, kind: palettePage, title: title, pageID: p.ID})
	}
	return items, best
}

func paletteEntries(app *state.App, reg *feature.Registry, query string) []paletteItem {
	taskItems, bestTask := paletteTaskEntries(app.Tasks.Get(), app.Selected.Get(), query)
	rows, bestCmd := matchCommandRows(app, reg, query)
	pageItems, bestPage := palettePageItems(app, reg, query)
	bestAction := bestCmd
	if bestPage > bestAction {
		bestAction = bestPage
	}
	actions := make([]paletteItem, 0, len(rows)+len(pageItems))
	for _, r := range rows {
		actions = append(actions, paletteItem{
			key: "cmd:" + r.cmd.ID, kind: paletteCommand, title: r.title, shortcut: r.shortcut, cmd: r.cmd,
		})
	}
	actions = append(actions, pageItems...)
	q := strings.TrimSpace(query)
	tasksFirst := len(taskItems) > 0 && (q == "" || bestTask >= bestAction)
	out := make([]paletteItem, 0, len(taskItems)+len(actions)+2)
	addTasks := func() {
		if len(taskItems) == 0 {
			return
		}
		out = append(out, paletteItem{key: "section:task", kind: paletteSection, title: i18n.T("shell.paletteSessions"), first: len(out) == 0})
		out = append(out, taskItems...)
	}
	addActions := func() {
		if len(actions) == 0 {
			return
		}
		out = append(out, paletteItem{key: "section:command", kind: paletteSection, title: i18n.T("shell.paletteCommands"), first: len(out) == 0})
		out = append(out, actions...)
	}
	if tasksFirst {
		addTasks()
		addActions()
	} else {
		addActions()
		addTasks()
	}
	return append(out, paletteSaid(app, len(out) == 0)...)
}

func paletteSaid(app *state.App, first bool) []paletteItem {
	st := convsearch.For(app, "palette").State.Get()
	if st.Kind == convsearch.Idle {
		return nil
	}
	out := []paletteItem{{key: "section:said", kind: paletteSection, title: i18n.T("convsearch.inConversations"), first: first}}
	for _, h := range st.Hits() {
		out = append(out, paletteItem{key: h.Key(), kind: paletteHit, title: h.Title, hit: h, query: st.Query})
	}
	for i, note := range convsearch.Notes(st) {
		out = append(out, paletteItem{key: "note:" + strconv.Itoa(i) + note, kind: paletteNote, title: note, failed: st.Kind == convsearch.Failed})
	}
	return out
}

func firstSelectable(items []paletteItem) string {
	for _, it := range items {
		if it.selectable() {
			return it.key
		}
	}
	return ""
}
