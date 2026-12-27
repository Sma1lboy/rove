package sessions

import (
	"rove-native/internal/kit"
	"slices"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/keys"
	"rove-native/internal/state"
)

// railIDs is rove-web's RAIL_IDS in order, less the ids the shell's own commands answer.
var railIDs = []string{
	"sidebar.nav", "sidebar.goto", "sidebar.select", "sidebar.tree.open", "sidebar.rename", "sidebar.pin",
	"sidebar.localMerge", "sidebar.delete", "sidebar.sort", "worktrees.open.sidebar", "sidebar.search.enter", "tasks.renameBranch",
	"tasks.cycleEngine", "tasks.openWorktree", "tasks.focusEngine", "task.new",
}

func railAction(store *keys.Store, candidates []string) (string, int) {
	snap := store.Snapshot()
	if snap == nil {
		return "", 0
	}
	for _, candidate := range candidates {
		for _, id := range railIDs {
			if slot := slices.Index(snap.ByID[id].Keys, candidate); slot >= 0 {
				return id, slot
			}
		}
	}
	return "", 0
}

func (r *rail) onKey(ev ui.KeyEvent) bool {
	store := keys.For(r.app)
	if store == nil || store.Armed() || ev.Key == ui.KeyUnknown {
		return false
	}
	plain := ev.Mods == 0
	stops := r.stops()
	at := r.at(stops)
	if r.searching.Peek() {
		// Plain keys belong to the search: none may fall through to a sidebar command.
		return plain && (r.searchKey(ev.Key, stops, at) || ev.Key != ui.KeyTab)
	}
	if plain && ev.Key == ui.KeyEscape && r.picked.PeekLen() > 0 {
		r.picked.Clear()
		return true
	}
	id, slot := railAction(store, keys.ChordCandidates(ev.Mods, ev.Key))
	if r.moving.Peek() {
		switch {
		case id == "sidebar.nav":
			r.keyed.Set(true)
			if at < len(stops) && stops[at].Kind == KindTask {
				r.moveRow(stops[at].ID, 1-2*(slot%2))
				r.cursor.Set(stops[at].Key)
			}
		case id == "sidebar.localMerge" || (plain && (ev.Key == ui.KeyEnter || ev.Key == ui.KeyEscape)):
			r.moving.Set(false)
		default:
			return false
		}
		return true
	}
	if id == "" {
		return false
	}
	r.keyed.Set(true)
	var row Item
	if at < len(stops) {
		row = stops[at]
		r.cursor.Set(row.Key)
	}
	switch id {
	case "sidebar.nav":
		r.moveTo(stops, at+1-2*(slot%2))
	case "sidebar.goto":
		switch {
		case slot%2 == 1:
			r.moveTo(stops, len(stops)-1)
		case time.Since(r.gAt) < ggWindow:
			r.moveTo(stops, 0)
			r.gAt = time.Time{}
		default:
			r.gAt = time.Now()
		}
	case "sidebar.select", "sidebar.tree.open":
		r.open(row)
	case "tasks.focusEngine":
		keys.FocusSurface(r.app, keys.SurfaceWorkspace)
	case "sidebar.sort":
		r.cycleSort()
	case "worktrees.open.sidebar":
		r.app.Page.Set("worktrees")
	case "sidebar.search.enter":
		r.openSearch()
	case "task.new":
		r.newTask(row)
	default:
		if row.Kind == KindTask {
			r.verb(row.ID, id)
		}
	}
	return true
}

func (r *rail) verb(taskID, id string) {
	app := r.app
	task, ok := findTask(app, taskID)
	if !ok {
		return
	}
	bot := task.Connector == "bot" || task.Connector == "bot-chat"
	switch id {
	case "sidebar.rename":
		renameTask(app, task)
	case "sidebar.pin":
		send(app, "task.pin", map[string]any{"taskId": task.ID, "pinned": !task.Pinned})
	case "sidebar.delete":
		if task.Connector != "bot" {
			Remove(app, task.ID)
		} else if task.Machine == nil {
			deleteBot(app, task.ID, task.Name())
		}
	case "tasks.renameBranch":
		if !bot && task.Branch != "" {
			renameBranch(app, task)
		}
	case "tasks.openWorktree":
		switch host := codeHost(task); {
		case bot:
		case host != "":
			toast(app, "", fill("sessions.elsewhereEditor", "host", host))
		default:
			openEditor(app, task.ID)
		}
	case "tasks.cycleEngine":
		if !bot && task.Machine == nil {
			cycleEngine(app, task)
		}
	case "sidebar.localMerge":
		if task.Machine == nil {
			r.setMove(true)
		}
	}
}

func cycleEngine(app *state.App, task state.Task) {
	current := ""
	if task.Engine != nil {
		current = task.Engine.ID
	}
	background(app, func() error {
		var reply struct {
			Engines []struct {
				ID        string `json:"id"`
				Name      string `json:"name"`
				Ready     *bool  `json:"ready"`
				Enabled   *bool  `json:"enabled"`
				Installed *bool  `json:"installed"`
			} `json:"engines"`
		}
		failed := func(err error) {
			app.Post(func() { toast(app, "error", fill("sessions.engineSwitchFailed", "error", kit.ErrorText(err))) })
		}
		if err := kit.Call(app, 20*time.Second, "engines.list", nil, &reply); err != nil {
			failed(err)
			return nil
		}
		no := func(b *bool) bool { return b != nil && !*b }
		var ids, names []string
		for _, e := range reply.Engines {
			if !no(e.Ready) && !no(e.Enabled) && !no(e.Installed) {
				ids, names = append(ids, e.ID), append(names, e.Name)
			}
		}
		if len(ids) == 0 {
			return nil
		}
		next := (slices.Index(ids, current) + 1) % len(ids)
		if ids[next] == current {
			return nil
		}
		if err := kit.Call(app, 20*time.Second, "task.setCommand", map[string]any{"taskId": task.ID, "engine": ids[next]}, nil); err != nil {
			failed(err)
			return nil
		}
		app.Post(func() { toast(app, "", fill("sessions.engineSwitched", "engine", names[next])) })
		return nil
	})
}

func (r *rail) cycleSort() {
	next := sortOrder[(slices.Index(sortOrder, modesFor(r.app).sort)+1)%len(sortOrder)]
	r.change(next, "")
	mode := map[SortMode]string{
		SortActivity: "sessions.sortActivity", SortRecent: "sessions.sortToastRecent", SortAttention: "sessions.sortToastAttention",
		SortName: "sessions.sortName", SortDefault: "sessions.sortDefault",
	}[next]
	toast(r.app, "", fill("sessions.sortToast", "mode", i18n.Peek(mode)))
}

func (r *rail) newTask(row Item) {
	if !r.canNewSession {
		return
	}
	id := row.ID
	if row.Kind == KindPane {
		id = row.TaskID
	}
	seed := state.NewSessionSeed{}
	if task, ok := findTask(r.app, id); ok {
		if task.Connector != "bot" && task.Connector != "bot-chat" {
			seed.Repo = task.Repo
		}
		if task.Machine != nil {
			seed.Machine = task.Machine.ID
		}
	}
	feature.OpenNewSession(r.app, seed)
}

func registerRailCommands(reg *feature.Registry) {
	run := func(id, key, binding string, do func(r *rail)) {
		reg.AddCommand(feature.Command{
			ID: id, Title: func() string { return i18n.T("sessions." + key) }, Bindings: []string{binding},
			Run: func(app *state.App) {
				// From the menu or the palette the sidebar may be folded away.
				app.SidebarOpen.Set(true)
				app.Post(func() {
					if r := railFor(app); r != nil {
						keys.FocusSurface(app, keys.SurfaceSidebar)
						do(r)
					}
				})
			},
		})
	}
	run("sidebar.search", "searchPlaceholder", "sidebar.search.enter", func(r *rail) { r.openSearch() })
	run("task.moveMode", "menuReorder", "task.moveMode", func(r *rail) { r.setMove(!r.moving.Peek()) })
}
