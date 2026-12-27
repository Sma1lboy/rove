package features

import (
	"context"
	"log"
	"slices"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/desktop"
	"rove-native/internal/feature"
	"rove-native/internal/feature/artifacts"
	"rove-native/internal/feature/bots"
	"rove-native/internal/feature/browser"
	"rove-native/internal/feature/chat"
	"rove-native/internal/feature/composer"
	"rove-native/internal/feature/connectors"
	"rove-native/internal/feature/contextview"
	"rove-native/internal/feature/continuechat"
	"rove-native/internal/feature/docs"
	"rove-native/internal/feature/files"
	"rove-native/internal/feature/inbox"
	"rove-native/internal/feature/kanban"
	"rove-native/internal/feature/mods"
	"rove-native/internal/feature/newsession"
	"rove-native/internal/feature/routines"
	"rove-native/internal/feature/sessions"
	"rove-native/internal/feature/settings"
	"rove-native/internal/feature/spaces"
	"rove-native/internal/feature/terminal"
	"rove-native/internal/feature/toolcard"
	"rove-native/internal/feature/update"
	"rove-native/internal/feature/usage"
	"rove-native/internal/feature/widgets"
	"rove-native/internal/feature/workspace"
	"rove-native/internal/feature/worktrees"
	"rove-native/internal/i18n"
	"rove-native/internal/keys"
	"rove-native/internal/landflow"
	"rove-native/internal/shell"
	"rove-native/internal/state"
)

func New() *feature.Registry {
	r := &feature.Registry{}
	handoff := func(app *state.App, taskID, tabID string) {
		continuechat.OpenHandoff(app, taskID, tabID, func(id string) { workspace.SelectTab(app, r, taskID, id) })
	}
	sessions.Handoff = handoff
	workspace.Register(r, workspace.Hooks{
		TerminalView:      terminal.ViewLeaf,
		TerminalFocus:     terminal.FocusLeaf,
		TerminalSearch:    terminal.OpenSearch,
		TerminalSize:      terminal.PaneSize,
		TerminalKeys:      terminal.SetKeyHandler,
		TerminalFocusHook: terminal.SetFocusHandler,
		TerminalQuote: func(app *state.App) {
			terminal.SetQuoteHandler(app, func(taskID, tabID, text string) { chat.AppendTerminalQuote(app, taskID, tabID, text) })
			terminal.SetHandoffHandler(app, func(taskID, tabID string) { handoff(app, taskID, tabID) })
		},
		TerminalReattach:  terminal.ReattachLeaf,
		TerminalResetting: terminal.SetResetting,
		Handoff:           handoff,
		PanelButtons:      shell.PanelButtons,
		HeaderLead:        shell.StackLead,
		ChatView:          chat.Embedded,
		ChatComposer:      chat.Composer,
		ChatFocus:         func(app *state.App, taskID, tabID string) { chat.Focus(app, r, taskID, tabID) },
		WelcomeView:       chat.Welcome,
		InitialTab:        func(app *state.App, taskID string) string { return app.BootTab(taskID) },
		TabSelected:       func(app *state.App, taskID, tabID string) { app.SetBootTab(taskID, tabID) },
	})
	sessions.SetPaneHooks(
		func(app *state.App, r *feature.Registry, taskIDs []string) map[string][]sessions.PaneInfo {
			panes := workspace.SidebarPanes(app, r, taskIDs)
			out := make(map[string][]sessions.PaneInfo, len(panes))
			for taskID, list := range panes {
				items := make([]sessions.PaneInfo, 0, len(list))
				for _, p := range list {
					items = append(items, sessions.PaneInfo{TaskID: p.TaskID, TabID: p.TabID, LeafID: p.LeafID, Label: p.Label, Active: p.Active})
				}
				out[taskID] = items
			}
			return out
		},
		workspace.SidebarPaneSelect,
		workspace.SidebarPaneRename,
		workspace.SidebarPaneClose,
	)
	sessions.Register(r)
	settings.Register(r)
	inbox.Register(r)
	bots.Register(r)
	routines.Register(r)
	kanban.Register(r)
	mods.Register(r)
	usage.Register(r)
	connectors.Register(r)
	browser.Register(r)
	artifacts.Register(r)
	docs.Register(r)
	spaces.Register(r)
	widgets.Register(r)
	composer.Register(r, composer.Hooks{Context: contextview.Chip})
	contextview.Register(r, contextview.Hooks{EngineTab: workspace.EngineTab})
	files.Register(r)
	newsession.Register(r)
	worktrees.Register(r)
	landflow.SetHooks(landflow.Hooks{Prefill: chat.PrefillDraft, Archive: sessions.Archive})
	update.Register(r)
	desktop.Register(r)
	r.SetInitialPage("new-session")
	toolcard.Register(r)
	r.AddCommand(feature.Command{
		ID:       "worktrees.open",
		Title:    func() string { return i18n.T("worktrees.title") },
		Keywords: "worktrees audit remove land 工作树 合入 删除",
		Run:      func(app *state.App) { app.Page.Set("worktrees") },
	})
	r.AddCommand(feature.Command{
		ID:       "shell.command-palette",
		Title:    func() string { return i18n.T("shell.cmdPalette") },
		Keywords: "commands palette",
		Bindings: []string{"palette.open"},
		Run: func(app *state.App) {
			app.PaletteSurface.Set(string(keys.CurrentSurface(app, r)))
			app.PaletteOpen.Set(true)
		},
	})
	r.AddCommand(feature.Command{
		ID:       "shell.help",
		Title:    func() string { return i18n.T("shell.cmdHelp") },
		Keywords: "keybindings shortcuts help 快捷键 帮助",
		Bindings: []string{"help.open"},
		Run:      func(app *state.App) { app.HelpOpen.Set(true) },
	})
	r.AddCommand(feature.Command{
		ID:       "shell.toggle-sidebar",
		Title:    func() string { return i18n.T("shell.cmdToggleSidebar") },
		Keywords: "sidebar hide show",
		Run:      func(app *state.App) { app.SidebarOpen.Set(!app.SidebarOpen.Peek()) },
	})
	r.AddCommand(feature.Command{
		ID:       "shell.settings",
		Title:    func() string { return i18n.T("shell.cmdSettings") },
		Keywords: "settings preferences 设置",
		Bindings: []string{"settings.open", "settings.open.sidebar"},
		Run:      func(app *state.App) { app.Page.Set("settings") },
	})
	r.AddCommand(feature.Command{
		ID:       "shell.inbox",
		Title:    func() string { return i18n.T("shell.cmdInbox") },
		Keywords: "inbox attention 收件箱",
		Bindings: []string{"inbox.show"},
		Run:      func(app *state.App) { app.Page.Set("inbox") },
	})
	r.AddCommand(feature.Command{
		ID:       "shell.routines",
		Title:    func() string { return i18n.T("shell.cmdRoutines") },
		Keywords: "routines automations schedule 例行任务",
		Bindings: []string{"automations.open"},
		Run:      func(app *state.App) { app.Page.Set("routines") },
	})
	r.AddCommand(feature.Command{
		ID:       "shell.refresh",
		Title:    func() string { return i18n.T("shell.refresh") },
		Keywords: "refresh restart daemon reload 刷新 重启",
		Bindings: []string{"app.refresh"},
		Run:      shell.RefreshRove,
	})
	r.AddCommand(feature.Command{
		ID:       "shell.update",
		Title:    func() string { return i18n.T("shell.cmdUpdate") },
		Keywords: "update version release 更新",
		Bindings: []string{"tasks.update"},
		Live: func(app *state.App) bool {
			_, ok := r.Page("update")
			return ok
		},
		Run: func(app *state.App) { app.Page.Set("update") },
	})
	r.AddCommand(feature.Command{
		ID:       "shell.focus-previous",
		Title:    func() string { return i18n.T("shell.cmdFocusPrev") },
		Keywords: "focus pane previous 焦点",
		Bindings: []string{"focus.previous"},
		Run:      func(app *state.App) { keys.FocusPane(app, r, keys.FocusPrev) },
	})
	r.AddCommand(feature.Command{
		ID:       "shell.focus-next",
		Title:    func() string { return i18n.T("shell.cmdFocusNext") },
		Keywords: "focus pane next 焦点",
		Bindings: []string{"focus.next"},
		Run:      func(app *state.App) { keys.FocusPane(app, r, keys.FocusNext) },
	})
	r.AddCommand(feature.Command{
		ID:       "shell.attention-next",
		Title:    func() string { return i18n.T("shell.cmdAttentionNext") },
		Keywords: "attention next inbox 下一个",
		Bindings: []string{"attention.next"},
		Run:      func(app *state.App) { jumpNextAttention(app, r) },
	})
	r.AddCommand(feature.Command{
		ID:       "shell.fork",
		Title:    func() string { return i18n.T("shell.cmdFork") },
		Keywords: "fork child session 派生",
		Bindings: []string{"chat.fork.new"},
		Live: func(app *state.App) bool {
			task, ok := selectedTask(app)
			return ok && canFork(task)
		},
		Run: func(app *state.App) { continuechat.OpenFork(app, app.Selected.Peek()) },
	})
	split, hasSplit := r.Command("workspace.paneClose")
	rename, hasRename := r.Command("workspace.tabRename")
	if hasSplit && hasRename {
		r.AddCommand(feature.Command{
			ID:       "shell.split-rename",
			Title:    func() string { return i18n.T("shell.cmdSplitRename") },
			Keywords: "rename split pane 重命名 分屏",
			Bindings: []string{"workspace.split.rename"},
			Live:     split.Live,
			Run:      rename.Run,
		})
	}
	if _, ok := r.Page("kanban"); ok {
		r.AddCommand(feature.Command{ID: "shell.kanban", Title: func() string { return i18n.T("shell.cmdKanban") }, Keywords: "kanban issues", Bindings: []string{"kanban.open"}, Live: func(app *state.App) bool { return app.Mods.Get()["kanban"] }, Run: func(app *state.App) { app.Page.Set("kanban") }})
	}
	if _, ok := r.Page("issues"); ok {
		r.AddCommand(feature.Command{ID: "shell.issues", Title: func() string { return i18n.T("shell.cmdIssues") }, Keywords: "github issues", Bindings: []string{"workItems.open"}, Live: func(app *state.App) bool { return app.Mods.Get()["issues"] }, Run: func(app *state.App) { app.Page.Set("issues") }})
	}
	return r
}

func selectedTask(app *state.App) (bridge.TaskRow, bool) {
	id := app.Selected.Peek()
	rows := app.Tasks.Peek()
	at := slices.IndexFunc(rows, func(row bridge.TaskRow) bool { return row.ID == id })
	if at < 0 {
		return bridge.TaskRow{}, false
	}
	return rows[at], true
}

func canFork(task bridge.TaskRow) bool {
	ownsBranch := task.OwnsBranch != nil && *task.OwnsBranch
	ownsCode := task.Kind == "task" || task.WorkspaceOn != "" && ownsBranch
	codeAway := task.Machine != nil && task.Machine.Stale || task.WorkspaceOn != "" && !ownsBranch
	bot := task.Connector == "bot" || task.Connector == "bot-chat"
	return ownsCode && !codeAway && !bot && !task.NoProject && !task.NoWorktree
}

func nextAttention(app *state.App) (state.Attention, bool) {
	payload := app.Payload.Peek()
	live := map[string]bool{}
	order := make([]string, 0, len(payload.Tasks))
	for _, task := range payload.Tasks {
		live[task.ID] = true
		order = append(order, task.ID)
	}
	rows := inbox.SortAttention(state.AvailableAttention(payload, app.Tabs.Peek()), order)
	rows = slices.DeleteFunc(rows, func(row state.Attention) bool {
		return row.Later || row.State != "routine_failed" && row.TaskID != "" && !live[row.TaskID]
	})
	if len(rows) == 0 {
		return state.Attention{}, false
	}
	selected := app.Selected.Peek()
	tab := workspace.CurrentTab(app, selected)
	at := slices.IndexFunc(rows, func(row state.Attention) bool {
		return selected != "" && row.TaskID == selected && row.TabID == tab
	})
	return rows[(at+1)%len(rows)], true
}

func jumpNextAttention(app *state.App, r *feature.Registry) {
	if workspace.JumpPaneAlert(app) {
		return
	}
	row, ok := nextAttention(app)
	if !ok {
		ui.Current().AddToast(ui.Toast{ID: "attention", Title: i18n.Peek("inbox.empty")})
		return
	}
	switch {
	case row.State == "routine_failed":
		app.Page.Set("routines")
	case row.TaskID == "":
		return
	default:
		app.Select(row.TaskID)
		if row.TabID != "" {
			workspace.SelectTab(app, r, row.TaskID, row.TabID)
			if row.Pane != "" {
				workspace.SidebarPaneSelect(app, r, row.TaskID, row.TabID, row.Pane)
			}
		}
	}
	if row.Unread {
		go markRead(app, row)
	}
}

func markRead(app *state.App, row state.Attention) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	args := map[string]any{"action": "read", "at": row.At}
	if row.EpisodeKey != "" {
		args["key"] = row.EpisodeKey
	}
	if row.GateID != "" {
		args["gateId"] = row.GateID
	}
	if row.TaskID != "" {
		args["taskId"] = row.TaskID
	}
	if err := app.Client.Request(ctx, "attention.update", args, nil); err != nil {
		log.Printf("[rove-native] attention.update: %v", err)
	}
}
