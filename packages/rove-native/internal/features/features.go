package features

import (
	"slices"

	"rove-native/internal/archiveflow"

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
	"rove-native/internal/feature/convsearch"
	"rove-native/internal/feature/docs"
	"rove-native/internal/feature/files"
	"rove-native/internal/feature/inbox"
	"rove-native/internal/feature/kanban"
	"rove-native/internal/feature/mods"
	"rove-native/internal/feature/newsession"
	"rove-native/internal/feature/pairing"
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
	handoff := func(app *state.App, taskID, tabID string) { app.OpenHandoff(taskID, tabID) }
	sessions.Handoff = handoff
	workspace.Register(r, workspace.Hooks{
		TerminalView:      terminal.ViewLeaf,
		TerminalFocus:     terminal.FocusLeaf,
		TerminalSearch:    terminal.OpenSearch,
		TerminalPage:      terminal.ScrollPage,
		TerminalSize:      terminal.PaneSize,
		TerminalKeys:      terminal.SetKeyHandler,
		TerminalFocusHook: terminal.SetFocusHandler,
		TerminalQuote: func(app *state.App) {
			terminal.SetQuoteHandler(app, func(taskID, tabID, text string) bool { return chat.AppendTerminalQuote(app, taskID, tabID, text) })
			terminal.SetHandoffHandler(app, func(taskID, tabID string) { handoff(app, taskID, tabID) })
		},
		TerminalReattach:  terminal.ReattachLeaf,
		TerminalResetting: terminal.SetResetting,
		Handoff:           handoff,
		PanelButtons:      shell.PanelButtons,
		HeaderLead:        shell.StackLead,
		HasLead:           shell.HasStack,
		ChatView:          chat.Embedded,
		ChatComposer:      chat.Composer,
		ChatFocus:         func(app *state.App, taskID, tabID string) { chat.Focus(app, r, taskID, tabID) },
		WelcomeView:       chat.Welcome,
		StatusDots:        sessions.StatusDots,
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
	r.TabDraft, r.SetTabDraft = chat.TabDraft, chat.SetTabDraft
	bots.Register(r)
	routines.Register(r)
	kanban.Register(r)
	mods.Register(r)
	usage.Register(r)
	connectors.Register(r)
	pairing.Register(r)
	browser.Register(r)
	artifacts.Register(r)
	docs.Register(r)
	spaces.Register(r)
	widgets.Register(r)
	composer.Register(r, composer.Hooks{Context: contextview.Chip})
	contextview.Register(r, contextview.Hooks{EngineTab: workspace.EngineTab})
	files.Register(r)
	newsession.Register(r)
	continuechat.Register(r, continuechat.Hooks{
		Picker: func(app *state.App) feature.EnginePicker {
			return composer.NewPicker(app,
				func(engine string) feature.EngineSet { return newsession.SavedSet(app, engine) },
				func(set feature.EngineSet) { newsession.KeepSet(app, set) })
		},
		Files:       composer.FilesView,
		Attach:      composer.AttachButton,
		Drop:        composer.DropFiles,
		Paste:       composer.PasteFiles,
		Pending:     composer.PendingFiles,
		DropPending: composer.DropPending,
		Uploaded:    composer.WhenUploaded,
		Failure:     chat.FailurePanel,
		Plate:       newsession.Plate,
		SelectTab: func(app *state.App, r *feature.Registry, taskID, tabID string) {
			workspace.SelectTab(app, r, taskID, tabID)
		},
	})
	worktrees.Register(r)
	convsearch.ShowChat = workspace.ShowChat
	landflow.SetHooks(landflow.Hooks{Prefill: chat.PrefillDraft, Archive: archiveflow.Open})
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
			surface := keys.CurrentSurface(app, r)
			if store := keys.For(app); store != nil && !store.Touched() || chat.ComposerFocused(app, r) {
				surface = keys.SurfaceNone
			}
			app.PaletteSurface.Set(string(surface))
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
		Run: func(app *state.App) {
			if !workspace.JumpPaneAlert(app) {
				desktop.NextAttention(app)
			}
		},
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
		Run: func(app *state.App) { app.OpenFork(app.Selected.Peek()) },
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
