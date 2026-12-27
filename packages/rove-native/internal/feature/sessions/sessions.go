package sessions

import (
	"maps"
	"slices"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/keys"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/statusdots"
)

type Look = statusdots.Look

const (
	LookWorking = statusdots.Working
	LookWaiting = statusdots.Waiting
	LookPaused  = statusdots.Paused
	LookError   = statusdots.Error
	LookDone    = statusdots.Done
	LookIdle    = statusdots.Idle
)

func LookOf(t bridge.TaskRow) Look {
	if s := t.RowStatus; s != nil {
		return statusdots.LookOf(s.Kind, s.Reason, s.AutoResumes)
	}
	switch t.Group {
	case "waiting-on-you":
		return LookWaiting
	case "working":
		return LookWorking
	case "landing", "ready-for-review":
		return LookDone
	}
	return LookIdle
}

// sized applies the sidebar row height setting: bot rows stand 14 taller and
// split panes 4 shorter, as rove-web's --rail-row does.
func sized(rows []Item, height float32) []Item {
	for i := range rows {
		switch rows[i].Kind {
		case KindTask:
			rows[i].Height += int(height) - 32
		case KindPane:
			rows[i].Height = int(height) - 4
		}
	}
	return rows
}

func View(app *state.App, reg *feature.Registry) {
	ctx := ui.Current()
	collapsed := ui.NewSignalFunc(decodeCollapsed(loadRailFile()), maps.Equal)
	engines := watchEngines(app)
	faces := watchBotAvatars(app)
	modes := initialModes(app)
	sortSig := ui.NewSignal(modes.sort)
	groupSig := ui.NewSignal(modes.group)
	userChanged := false
	pins := ui.NewSignalFunc([]string(nil), slices.Equal)
	ui.OnCleanup(watchRailPrefs(app, sortSig, groupSig, pins, &userChanged))
	watchCollapsed(collapsed)
	canNewSession := false
	if reg != nil {
		_, canNewSession = reg.Page("new-session")
	}
	change := func(sort SortMode, group GroupMode) {
		changeModes(app, ctx, sortSig, groupSig, sort, group, &userChanged)
	}
	a := &actions{app: app, collapsed: collapsed}
	r := &rail{
		app: app, reg: reg, ctx: ctx, a: a, change: change, canNewSession: canNewSession, pins: pins,
		searching: ui.NewSignal(false), query: ui.NewSignal(""), cursor: ui.NewSignal(""), keyed: ui.NewSignal(false),
		moving: ui.NewSignal(false), picked: ui.NewSet[string](), drag: ui.NewSignal(dragState{}),
	}
	rails.Store(app, r)
	ui.OnCleanup(func() { rails.CompareAndDelete(app, r) })
	var items func() []Item
	shownProjects := func() (repos []string) {
		for _, it := range items() {
			if it.Kind == KindGroup && it.Repo != "" && !it.Bots && !it.Ungrouped {
				repos = append(repos, it.Repo)
			}
		}
		return repos
	}
	// base is the list before a drag's preview, the order drop targets are read from.
	base := func() []Item {
		tasks := app.Tasks.Get()
		peekFolded := app.Prefs.Get().RailFoldShowsActive
		openID := ""
		if selected := app.Selected.Get(); selected != "" {
			for _, t := range tasks {
				if t.ID == selected && t.ParentTaskID != "" {
					openID = selected
					break
				}
			}
		}
		var find *finder
		if r.searching.Get() {
			find = newFinder(r.query.Get(), app.Payload.Get())
		}
		rows := buildFold(tasks, nil, collapsed.Get(), sortSig.Get(), groupSig.Get(), peekFolded, openID, find)
		height := app.Prefs.Get().RailRowHeight
		if find != nil {
			return sized(rows, height)
		}
		return sized(r.pinned(withSplitPanes(rows, app, reg)), height)
	}
	items = func() []Item { return r.preview(base()) }
	r.items, r.base = items, base
	// The daemon's next task list is the truth a dropped row was previewing.
	ui.WatchFunc(func() []bridge.TaskRow { return app.Tasks.Get() }, func(_, _ []bridge.TaskRow) {
		if r.drag.Peek().dropped {
			r.drag.Set(dragState{})
		}
	}, nil)
	// The open session stays in view, however it was opened, boot included.
	ui.WatchFunc(func() string {
		key := "t:" + app.Selected.Get()
		if stopIndex(items(), key) < 0 {
			return ""
		}
		return key
	}, func(key, _ string) { r.scrollTo(key) }, nil)
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Box().Style(s.Height(4))
		ui.Show(r.searching.Get, r.searchChip, func() {})
		ui.Show(r.moving.Get, r.moveChip, func() {})
		ui.Show(func() bool { return app.Loaded.Get() && !r.searching.Get() && len(items()) == 0 }, func() {
			ui.Text(func() string { return i18n.T("sessions.empty") }).Style(
				s.FontSize(kit.Type(app).Meta),
				s.Width(s.Fill), s.Padding(12, 8, 12, 12), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}, func() {})
		var list *ui.ListElement[Item, string]
		ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			list = ui.List(items, func(it Item) string { return it.Key }, func(it Item, _ ui.ListRow) {
				switch it.Kind {
				case KindGroup:
					groupRow(r, it, shownProjects)
				case KindPane:
					paneRow(app, it, reg, kit.Type(app))
				default:
					taskRow(r, it, engines, faces)
				}
			}).EstimatedRowHeight(32).Overscan(4).MoveAnimation(ui.Animation{Duration: 150 * time.Millisecond}).
				Label(func() string { return i18n.T("sessions.listLabel") }).
				Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill))
			list.Scrollbars(false)
			r.list = list
			// A list takes no focus until it chooses rows; without it no sidebar key arrives.
			list.Focusable().OnKey(r.onKey)
			r.pickBar()
		})
		keys.SetFocusTarget(app, keys.SurfaceSidebar, func() {
			list.Focus()
		})
	})
}

// StatusDots is the sidebar's status glyph for a row shown elsewhere.
func StatusDots(app *state.App, ctx *ui.Context, row func() bridge.TaskRow) {
	statusdots.View(app, ctx, func() Look { return LookOf(row()) }, func() float64 { return 0 }, 11, 3, 1)
}
