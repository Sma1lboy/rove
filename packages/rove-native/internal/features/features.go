package features

import (
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/feature/bots"
	"rove-native/internal/feature/browser"
	"rove-native/internal/feature/chat"
	"rove-native/internal/feature/composer"
	"rove-native/internal/feature/files"
	"rove-native/internal/feature/inbox"
	"rove-native/internal/feature/newsession"
	"rove-native/internal/feature/routines"
	"rove-native/internal/feature/sessions"
	"rove-native/internal/feature/settings"
	"rove-native/internal/feature/terminal"
	"rove-native/internal/feature/toolcard"
	"rove-native/internal/feature/workspace"
	"rove-native/internal/i18n"
	"rove-native/internal/shell"
	"rove-native/internal/state"
)

func New() *feature.Registry {
	r := &feature.Registry{}
	workspace.Register(r, workspace.Hooks{TerminalView: terminal.ViewLeaf, TerminalFocus: terminal.FocusLeaf, TerminalSearch: terminal.OpenSearch, TerminalSize: terminal.PaneSize, TerminalKeys: terminal.SetKeyHandler, TerminalFocusHook: terminal.SetFocusHandler, TerminalQuote: func(app *state.App) {
		terminal.SetQuoteHandler(app, func(taskID, tabID, text string) { chat.AppendTerminalQuote(app, taskID, tabID, text) })
	}, TerminalReattach: terminal.ReattachLeaf, PanelButtons: shell.PanelButtons, ChatView: chat.Embedded, ChatComposer: chat.Composer})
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
