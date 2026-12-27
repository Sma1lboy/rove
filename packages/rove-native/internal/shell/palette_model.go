package shell

import (
	"cmp"
	"fmt"
	"slices"
	"strconv"
	"strings"

	"rove-native/internal/feature"
	"rove-native/internal/feature/convsearch"
	"rove-native/internal/i18n"
	"rove-native/internal/keys"
	"rove-native/internal/state"
	"rove-native/internal/statusdots"
)

const (
	paletteMaxTasks    = 8
	paletteRecentTasks = 5
)

type paletteKind int

const (
	paletteSection paletteKind = iota
	paletteNote
	paletteError
	paletteEmpty
	paletteCommand
	palettePage
	paletteArchive
	paletteMachines
	paletteReport
	paletteTask
	paletteHit
)

func (k paletteKind) selectable() bool { return k >= paletteCommand }

type paletteItem struct {
	key      string
	kind     paletteKind
	id       string
	title    string
	meta     string
	hit      convsearch.Hit
	query    string
	look     statusdots.Look
	since    float64
	dots     bool
	archived bool
	first    bool
}

type paletteAction struct {
	item  paletteItem
	chord string
}

func paletteCommands(app *state.App, reg *feature.Registry, surface keys.Surface) []paletteAction {
	store := keys.For(app)
	if store == nil {
		return nil
	}
	prefix := store.SnapSignal().Get().PrefixKey()
	commands := keys.LiveCommands(app, reg, surface)
	slices.SortStableFunc(commands, func(a, b keys.Command) int {
		if c := cmp.Compare(a.Rank(surface), b.Rank(surface)); c != 0 {
			return c
		}
		if a.Prefix == b.Prefix {
			return 0
		}
		if a.Prefix {
			return 1
		}
		return -1
	})
	seen := map[string]bool{"palette.open": true}
	var out []paletteAction
	for _, cmd := range commands {
		if len(cmd.Chords) == 0 || seen[cmd.ID] {
			continue
		}
		seen[cmd.ID] = true
		chord := cmd.Chords[0]
		if cmd.Prefix {
			chord = prefix + " + " + chord
		}
		out = append(out, paletteAction{
			item:  paletteItem{key: "cmd:" + cmd.ID, kind: paletteCommand, id: cmd.ID, title: bindingDesc(cmd.Row)},
			chord: chord,
		})
	}
	return out
}

func palettePlaces(app *state.App, reg *feature.Registry) []paletteAction {
	page := func(id, title string) paletteAction {
		return paletteAction{item: paletteItem{key: "page:" + id, kind: palettePage, id: id, title: title}}
	}
	var out []paletteAction
	if _, ok := reg.Page("usage"); ok {
		out = append(out, page("usage", i18n.T("usage.title")))
	}
	if _, ok := reg.Page("issues"); ok && app.Mods.Get()["issues"] {
		out = append(out, page("issues", i18n.T("shell.paletteReviews")))
	}
	return append(out,
		paletteAction{item: paletteItem{key: "util:archive", kind: paletteArchive, title: i18n.T("shell.paletteArchive")}},
		paletteAction{item: paletteItem{key: "util:machines", kind: paletteMachines, title: i18n.T("shell.paletteMachines")}},
		paletteAction{item: paletteItem{key: "util:report", kind: paletteReport, title: i18n.T("shell.paletteReport")}},
	)
}

func paletteActions(app *state.App, reg *feature.Registry, surface keys.Surface, query string) (items []paletteItem, best int) {
	type scored struct {
		item  paletteItem
		score int
	}
	var commands []scored
	for _, row := range paletteCommands(app, reg, surface) {
		if matchesAction(query, row.item.title, row.chord) {
			commands = append(commands, scored{row.item, max(matchScore(query, row.item.title), matchScore(query, row.chord))})
		}
	}
	slices.SortStableFunc(commands, func(a, b scored) int { return cmp.Compare(b.score, a.score) })
	for _, row := range commands {
		items, best = append(items, row.item), max(best, row.score)
	}
	for _, row := range palettePlaces(app, reg) {
		if fuzzyMatch(query, row.item.title) {
			items, best = append(items, row.item), max(best, matchScore(query, row.item.title))
		}
	}
	return items, best
}

func rankTasks(query string, all []state.Task, visits []string) (tasks []state.Task, best int) {
	eligible := slices.DeleteFunc(slices.Clone(all), func(task state.Task) bool { return task.Routine || task.Deleting })
	if query == "" {
		active := slices.DeleteFunc(eligible, func(task state.Task) bool { return task.Archived })
		seen := map[string]bool{}
		pick := func(task state.Task) {
			if len(tasks) < paletteRecentTasks && !seen[task.ID] {
				seen[task.ID] = true
				tasks = append(tasks, task)
			}
		}
		for _, id := range visits {
			if at := slices.IndexFunc(active, func(task state.Task) bool { return task.ID == id }); at >= 0 {
				pick(active[at])
			}
		}
		for _, task := range active {
			pick(task)
		}
		return tasks, min(len(tasks), 1)
	}
	type scored struct {
		task  state.Task
		score int
	}
	var hits []scored
	for _, task := range eligible {
		if score := scoreTask(query, task, slices.Index(visits, task.ID)); score > 0 {
			hits = append(hits, scored{task, score})
		}
	}
	slices.SortStableFunc(hits, func(a, b scored) int { return cmp.Compare(b.score, a.score) })
	for _, hit := range hits[:min(len(hits), paletteMaxTasks)] {
		tasks, best = append(tasks, hit.task), max(best, hit.score)
	}
	return tasks, best
}

func taskItem(task state.Task, project string) paletteItem {
	item := paletteItem{
		key: "task:" + task.ID, kind: paletteTask, id: task.ID, title: task.Name(), meta: project,
		look: statusdots.Idle, archived: task.Archived, dots: !task.Archived && task.Connector != "bot",
	}
	if task.Archived {
		item.meta = fmt.Sprintf(i18n.T("shell.searchArchived"), project)
	}
	number := 0
	if task.PR != nil {
		number = task.PR.Number
	} else if len(task.SessionPRs) > 0 {
		number = task.SessionPRs[0].Number
	}
	if number > 0 {
		item.meta = "#" + strconv.Itoa(number) + " · " + item.meta
	}
	if status := task.RowStatus; status != nil {
		item.look, item.since = statusdots.LookOf(status.Kind, status.Reason, status.AutoResumes), status.Since
	}
	return item
}

func hitItems(said convsearch.State, tasks []state.Task) []paletteItem {
	hits := said.Hits()
	out := make([]paletteItem, 0, len(hits))
	for _, hit := range hits {
		archived := slices.ContainsFunc(tasks, func(task state.Task) bool { return task.ID == hit.TaskID && task.Archived })
		out = append(out, paletteItem{key: hit.Key(), kind: paletteHit, id: hit.TaskID, title: hit.Title, hit: hit, query: said.Query, archived: archived})
	}
	return out
}

func paletteEntries(app *state.App, reg *feature.Registry, surface keys.Surface, query string, visits []string, search *convsearch.Search) []paletteItem {
	query = strings.TrimSpace(query)
	said := search.State.Get()
	payload := app.Payload.Get()
	all := slices.Concat(payload.Tasks, payload.Archived)
	nameOf := projectNamer(all)
	tasks, bestTask := rankTasks(query, all, visits)
	actions, bestAction := paletteActions(app, reg, surface, query)
	var out []paletteItem
	section := func(id, titleKey string) {
		out = append(out, paletteItem{key: "section:" + id, kind: paletteSection, title: i18n.T(titleKey), first: len(out) == 0})
	}
	addTasks := func() {
		if len(tasks) == 0 {
			return
		}
		section("tasks", "shell.paletteSessions")
		for _, task := range tasks {
			out = append(out, taskItem(task, nameOf(task)))
		}
	}
	addActions := func() {
		if len(actions) == 0 {
			return
		}
		if len(tasks) > 0 || len([]rune(query)) >= convsearch.MinChars {
			section("commands", "shell.paletteCommands")
		}
		out = append(out, actions...)
	}
	hits := hitItems(said, all)
	if len(tasks)+len(actions)+len(hits) == 0 && !search.Pending(query) {
		out = append(out, paletteItem{key: "empty", kind: paletteEmpty, title: i18n.T("shell.paletteEmpty")})
	}
	if len(tasks) > 0 && (query == "" || bestTask >= bestAction) {
		addTasks()
		addActions()
	} else {
		addActions()
		addTasks()
	}
	if said.Kind != convsearch.Idle {
		section("said", "shell.searchIn")
	}
	out = append(out, hits...)
	for i, note := range convsearch.Notes(said) {
		kind := paletteNote
		if said.Kind == convsearch.Failed {
			kind = paletteError
		}
		out = append(out, paletteItem{key: "note:" + strconv.Itoa(i), kind: kind, title: note})
	}
	return out
}

func firstSelectable(items []paletteItem) string {
	for _, item := range items {
		if item.kind.selectable() {
			return item.key
		}
	}
	return ""
}

func itemByKey(items []paletteItem, key string) (paletteItem, int) {
	at := slices.IndexFunc(items, func(item paletteItem) bool { return item.key == key })
	if at < 0 {
		return paletteItem{}, -1
	}
	return items[at], at
}
