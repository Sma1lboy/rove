package desktop

import (
	"log"
	"slices"
	"strings"

	"github.com/egoist/mygo"

	"rove-native/internal/feature"
	"rove-native/internal/feature/browser"
	"rove-native/internal/i18n"
	"rove-native/internal/keys"
	"rove-native/internal/state"
)

type MenuHost struct {
	App         *state.App
	Reg         *feature.Registry
	BrowserURL  string
	Window      func() *mygo.Window
	Show        func()
	Zoom        func(step int)
	CheckUpdate func()
}

var menuHost MenuHost

func InstallMenu(host MenuHost) {
	menuHost = host
	buildMenu()
}

func bound(id string) bool {
	if menuHost.Reg == nil {
		return false
	}
	for _, command := range menuHost.Reg.Commands() {
		if slices.Contains(command.Bindings, id) {
			return true
		}
	}
	return false
}

func runBinding(id string) func(*mygo.MenuItem, *mygo.Window) {
	return func(_ *mygo.MenuItem, focused *mygo.Window) {
		if isComputerWindow(focused) {
			return
		}
		if w := menuHost.Window(); w == nil || !w.IsVisible() {
			menuHost.Show()
			return
		}
		menuHost.Show()
		app, reg := menuHost.App, menuHost.Reg
		run := func() { keys.RunBinding(app, reg, id) }
		if id == "chat.tab.close" {
			browser.CloseFocusedTab(app, run)
			return
		}
		app.Post(run)
	}
}

func clicked(fn func()) func(*mygo.MenuItem, *mygo.Window) {
	return func(*mygo.MenuItem, *mygo.Window) { fn() }
}

func command(label, id string) *mygo.MenuItem {
	if !bound(id) {
		return nil
	}
	item := &mygo.MenuItem{Label: label, Click: runBinding(id)}
	if store := keys.For(menuHost.App); menuHost.App != nil && store != nil {
		if snap := store.Snapshot(); snap != nil {
			if row := snap.ByID[id]; len(row.Keys) > 0 {
				item.Accelerator = accelerator(row.Keys[0])
			}
		}
	}
	return item
}

func role(label string, r mygo.MenuRole) *mygo.MenuItem {
	return &mygo.MenuItem{Label: label, Role: r}
}

func submenu(label string, items ...*mygo.MenuItem) *mygo.MenuItem {
	out := make([]*mygo.MenuItem, 0, len(items))
	for _, item := range items {
		if item == nil {
			continue
		}
		if item.Type == mygo.Separator().Type && (len(out) == 0 || out[len(out)-1].Type == item.Type) {
			continue
		}
		out = append(out, item)
	}
	return &mygo.MenuItem{Label: label, Submenu: out}
}

func openExternal(raw string) {
	go func() {
		if err := mygo.Shell.OpenExternal(raw); err != nil {
			log.Printf("open %s: %v", raw, err)
		}
	}()
}

func appLabel(key string) string {
	return strings.ReplaceAll(i18n.Peek(key), "{app}", AppName)
}

func buildMenu() {
	h := menuHost
	items := []*mygo.MenuItem{}
	if bound("task.new.global") {
		items = append(items, &mygo.MenuItem{Label: i18n.Peek("desktop.menuNewSession"), Click: runBinding("task.new.global")})
	}
	mygo.App.Dock.SetMenu(mygo.NewMenu(items))
	zoom := func(label, accel string, step int) *mygo.MenuItem {
		return &mygo.MenuItem{Label: label, Accelerator: accel, Click: func(_ *mygo.MenuItem, focused *mygo.Window) {
			if !isComputerWindow(focused) && h.Zoom != nil {
				h.Zoom(step)
			}
		}}
	}
	zoomIn := zoom(i18n.Peek("desktop.menuZoomIn"), "Command+Plus", 1)
	zoomIn.Role = mygo.RoleZoomIn
	reload := func(label, accel string, hard bool) *mygo.MenuItem {
		return &mygo.MenuItem{Label: label, Accelerator: accel, Click: func(_ *mygo.MenuItem, focused *mygo.Window) {
			if isComputerWindow(focused) {
				focused.Page().Reload()
			} else if h.App != nil {
				browser.ReloadFocusedTab(h.App, hard, h.App.Client.Reconnect)
			}
		}}
	}
	closeWindow := role(i18n.Peek("desktop.menuCloseWindow"), mygo.RoleClose)
	closeWindow.Accelerator = "Command+Shift+W"
	var browser *mygo.MenuItem
	if h.BrowserURL != "" {
		browser = &mygo.MenuItem{Label: i18n.Peek("desktop.menuOpenBrowser"), Click: clicked(func() { openExternal(h.BrowserURL) })}
	}
	mygo.App.SetMenu(mygo.NewMenu([]*mygo.MenuItem{
		submenu(AppName,
			role(appLabel("desktop.menuAbout"), mygo.RoleAbout),
			&mygo.MenuItem{Label: i18n.Peek("desktop.menuCheckUpdates"), Click: clicked(h.CheckUpdate)},
			mygo.Separator(),
			command(i18n.Peek("desktop.menuSettings"), "settings.open"),
			&mygo.MenuItem{Label: i18n.Peek("desktop.menuSetProgram"), Click: clicked(func() { go changeRoveProgram(h.Window()) })},
			mygo.Separator(),
			role(i18n.Peek("desktop.menuServices"), mygo.RoleServices),
			mygo.Separator(),
			role(appLabel("desktop.menuHide"), mygo.RoleHide),
			role(i18n.Peek("desktop.menuHideOthers"), mygo.RoleHideOthers),
			role(i18n.Peek("desktop.menuShowAll"), mygo.RoleUnhide),
			mygo.Separator(),
			role(appLabel("desktop.menuQuit"), mygo.RoleQuit),
		),
		submenu(i18n.Peek("desktop.menuFile"),
			command(i18n.Peek("desktop.menuNewSession"), "task.new.global"),
			command(i18n.Peek("desktop.menuNewSessionHere"), "chat.tab.new"),
			mygo.Separator(),
			command(i18n.Peek("desktop.menuCloseTab"), "chat.tab.close"),
			closeWindow,
		),
		submenu(i18n.Peek("desktop.menuEdit"),
			role(i18n.Peek("desktop.menuUndo"), mygo.RoleUndo),
			role(i18n.Peek("desktop.menuRedo"), mygo.RoleRedo),
			mygo.Separator(),
			role(i18n.Peek("desktop.menuCut"), mygo.RoleCut),
			role(i18n.Peek("desktop.menuCopy"), mygo.RoleCopy),
			role(i18n.Peek("desktop.menuPaste"), mygo.RolePaste),
			role(i18n.Peek("desktop.menuSelectAll"), mygo.RoleSelectAll),
			mygo.Separator(),
			command(i18n.Peek("desktop.menuFindSession"), "sidebar.search.enter"),
		),
		submenu(i18n.Peek("desktop.menuView"),
			command(i18n.Peek("desktop.menuSearchCommands"), "palette.open"),
			command(i18n.Peek("desktop.menuToggleFiles"), "workspace.filesToggle"),
			command(i18n.Peek("desktop.menuSplitRight"), "workspace.split.right"),
			command(i18n.Peek("desktop.menuSplitDown"), "workspace.split.down"),
			mygo.Separator(),
			reload(i18n.Peek("desktop.menuReload"), "CmdOrCtrl+R", false),
			reload(i18n.Peek("desktop.menuForceReload"), "Shift+CmdOrCtrl+R", true),
			mygo.Separator(),
			zoom(i18n.Peek("desktop.menuActualSize"), "Command+0", 0),
			zoomIn,
			zoom(i18n.Peek("desktop.menuZoomOut"), "Command+-", -1),
			mygo.Separator(),
			role(i18n.Peek("desktop.menuFullScreen"), mygo.RoleToggleFullScreen),
		),
		submenu(i18n.Peek("desktop.menuGo"),
			command(i18n.Peek("desktop.menuInbox"), "inbox.show"),
			command(i18n.Peek("desktop.menuRoutines"), "automations.open"),
			command(i18n.Peek("desktop.menuNextAttention"), "attention.next"),
		),
		submenu(i18n.Peek("desktop.menuWindow"),
			role(i18n.Peek("desktop.menuMinimize"), mygo.RoleMinimize),
			role(i18n.Peek("desktop.menuZoom"), mygo.RoleZoom),
			mygo.Separator(),
			command(i18n.Peek("desktop.menuPrevTab"), "chat.tab.cycle-prev"),
			command(i18n.Peek("desktop.menuNextTab"), "chat.tab.cycle-next"),
			mygo.Separator(),
			role(i18n.Peek("desktop.menuFront"), mygo.RoleFront),
		),
		submenu(i18n.Peek("desktop.menuHelp"),
			command(i18n.Peek("desktop.menuShortcuts"), "help.open"),
			&mygo.MenuItem{Label: i18n.Peek("desktop.menuDocs"), Click: clicked(func() { openExternal(DocsURL) })},
			browser,
			&mygo.MenuItem{Label: i18n.Peek("desktop.showLog"), Click: clicked(RevealLog)},
			&mygo.MenuItem{Label: i18n.Peek("desktop.exportDiagnostics"), Click: clicked(func() { go ExportDiagnostics(h.App, h.Window()) })},
		),
	}))
}
