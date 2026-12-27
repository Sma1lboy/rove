package sessions

import (
	"maps"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/feature/continuechat"
	"rove-native/internal/i18n"
	"rove-native/internal/keys"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type Look string

const (
	LookWorking Look = "working"
	LookWaiting Look = "waiting"
	LookPaused  Look = "paused"
	LookError   Look = "error"
	LookDone    Look = "done"
	LookIdle    Look = "idle"
)

func LookOf(t bridge.TaskRow) Look {
	if s := t.RowStatus; s != nil {
		switch s.Kind {
		case "busy", "running":
			return LookWorking
		case "needs-input":
			return LookWaiting
		case "attention":
			if s.Reason == "rate_limited" && s.AutoResumes {
				return LookPaused
			}
			return LookError
		case "unseen":
			return LookDone
		default:
			return LookIdle
		}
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

func LookColor(p theme.Palette, look Look) s.Color {
	switch look {
	case LookWorking:
		return p.Info
	case LookWaiting:
		return p.Warning
	case LookError:
		return p.Error
	case LookDone:
		return p.Success
	default:
		return p.Muted
	}
}

func sessionType(app *state.App) theme.TypeScale {
	return theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
}

func View(app *state.App, reg *feature.Registry) {
	ctx := ui.Current()
	sz := theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
	collapsed := ui.NewSignalFunc(decodeCollapsed(loadRailFile()), maps.Equal)
	engines := watchEngines(app)
	faces := watchBotAvatars(app)
	machines := watchMachines(app, ctx)
	modes := initialModes(app)
	sortSig := ui.NewSignal(modes.sort)
	groupSig := ui.NewSignal(modes.group)
	userChanged := false
	ui.OnCleanup(watchRailPrefs(app, sortSig, groupSig, &userChanged))
	watchCollapsed(collapsed)
	canNewSession := false
	if reg != nil {
		_, canNewSession = reg.Page("new-session")
	}
	change := func(sort SortMode, group GroupMode) {
		changeModes(app, ctx, sortSig, groupSig, sort, group, &userChanged)
	}
	a := newActions(app, ctx, collapsed)
	items := func() []Item {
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
		base := buildFold(tasks, nil, collapsed.Get(), sortSig.Get(), groupSig.Get(), peekFolded, openID)
		return withSplitPanes(base, app, reg)
	}
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Box().Style(s.Height(4))
		recapSection(app)
		ui.Show(func() bool { return app.Loaded.Get() && len(items()) == 0 }, func() {
			ui.Text(func() string { return i18n.T("sessions.empty") }).Style(
				s.FontSize(sz.Meta),
				s.Width(s.Fill), s.Padding(12, 8), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}, func() {})
		list := ui.List(items, func(it Item) string { return it.Key }, func(it Item, _ ui.ListRow) {
			if it.Kind == KindGroup {
				groupRow(app, reg, it, collapsed, canNewSession, change)
				return
			}
			if it.Kind == KindPane {
				paneRow(app, it, reg, sessionType(app))
				return
			}
			taskRow(app, ctx, it, collapsed, engines, faces, machines, a)
		}).EstimatedRowHeight(32).Overscan(4).Label(func() string { return i18n.T("sessions.listLabel") }).Style(
			s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		).Scrollbars(false)
		keys.SetFocusTarget(app, keys.SurfaceSidebar, func() {
			list.Focus()
		})
	})
	renameDialog(a)
	continuechat.Dialogs(app)
}

func groupLabel(mode GroupMode) string {
	switch mode {
	case GroupState:
		return i18n.T("sessions.groupState")
	case GroupLatest:
		return i18n.T("sessions.groupLatest")
	default:
		return i18n.T("sessions.groupProject")
	}
}

func sortLabel(mode SortMode) string {
	switch mode {
	case SortActivity:
		return i18n.T("sessions.sortActivity")
	case SortAttention:
		return i18n.T("sessions.sortAttention")
	case SortName:
		return i18n.T("sessions.sortName")
	case SortDefault:
		return i18n.T("sessions.sortDefault")
	default:
		return i18n.T("sessions.sortRecent")
	}
}
