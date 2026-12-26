package features

import (
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/feature/bots"
	"rove-native/internal/feature/browser"
	"rove-native/internal/feature/chat"
	"rove-native/internal/feature/composer"
	"rove-native/internal/feature/connectors"
	"rove-native/internal/feature/files"
	"rove-native/internal/feature/inbox"
	"rove-native/internal/feature/kanban"
	"rove-native/internal/feature/newsession"
	"rove-native/internal/feature/routines"
	"rove-native/internal/feature/sessions"
	"rove-native/internal/feature/settings"
	"rove-native/internal/feature/terminal"
	"rove-native/internal/feature/toolcard"
	"rove-native/internal/feature/usage"
	"rove-native/internal/feature/workspace"
	"rove-native/internal/i18n"
	"rove-native/internal/shell"
	"rove-native/internal/state"
)

func New() *feature.Registry {
	r := &feature.Registry{}
	workspace.Register(r, workspace.Hooks{
		TerminalView: terminal.ViewLeaf, TerminalFocus: terminal.FocusLeaf, TerminalSearch: terminal.OpenSearch,
		TerminalSize: terminal.PaneSize, TerminalKeys: terminal.SetKeyHandler, TerminalFocusHook: terminal.SetFocusHandler,
		TerminalReattach: terminal.ReattachLeaf, PanelButtons: shell.PanelButtons,
		ChatView: chat.Embedded, ChatComposer: chat.Composer, WelcomeView: chat.Welcome,
		InitialTab:  func(app *state.App, taskID string) string { return app.BootTab(taskID) },
		TabSelected: func(app *state.App, taskID, tabID string) { app.SetBootTab(taskID, tabID) },
	})
	sessions.SetTabHooks(
		func(app *state.App, r *feature.Registry, taskID string) []sessions.TabInfo {
			tabs := workspace.SidebarTabs(app, r, taskID)
			out := make([]sessions.TabInfo, 0, len(tabs))
			for _, t := range tabs {
				out = append(out, sessions.TabInfo{ID: t.ID, Label: t.Label, Active: t.Active})
			}
			return out
		},
		workspace.SidebarTabSelect,
		workspace.SidebarTabClose,
	)
	sessions.Register(r)
	settings.Register(r)
	inbox.Register(r)
	bots.Register(r)
	routines.Register(r)
	kanban.Register(r)
	usage.Register(r)
	connectors.Register(r)
	browser.Register(r)
	composer.Register(r)
	files.Register(r)
	newsession.Register(r)
	r.SetInitialPage("new-session")
	toolcard.Register(r)
	r.AddCommand(feature.Command{
		ID:       "shell.command-palette",
		Title:    func() string { return i18n.T("shell.cmdPalette") },
		Keywords: "commands palette",
		Shortcut: ui.KeyShortcut{Mods: ui.Cmd, Key: ui.KeyK},
		Run:      func(app *state.App) { app.PaletteOpen.Set(true) },
	})
	r.AddCommand(feature.Command{
		ID:       "shell.toggle-sidebar",
		Title:    func() string { return i18n.T("shell.cmdToggleSidebar") },
		Keywords: "sidebar hide show",
		Shortcut: ui.KeyShortcut{Mods: ui.Cmd, Key: ui.KeyB},
		Run:      func(app *state.App) { app.SidebarOpen.Set(!app.SidebarOpen.Peek()) },
	})
	return r
}
