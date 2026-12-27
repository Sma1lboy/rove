package desktop

import (
	"log"
	"slices"

	"github.com/egoist/mygo"

	"rove-native/internal/feature"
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
	items := []*mygo.MenuItem{}
	if bound("task.new.global") {
		items = append(items, &mygo.MenuItem{Label: "New Session", Click: runBinding("task.new.global")})
	}
	mygo.App.Dock.SetMenu(mygo.NewMenu(items))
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
		app.Post(func() { keys.RunBinding(app, reg, id) })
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

func buildMenu() {
	h := menuHost
	zoom := func(label, accel string, step int) *mygo.MenuItem {
		return &mygo.MenuItem{Label: label, Accelerator: accel, Click: func(_ *mygo.MenuItem, focused *mygo.Window) {
			if !isComputerWindow(focused) && h.Zoom != nil {
				h.Zoom(step)
			}
		}}
	}
	zoomIn := zoom("Zoom In", "Command+Plus", 1)
	zoomIn.Role = mygo.RoleZoomIn
	reload := func(label, accel string) *mygo.MenuItem {
		return &mygo.MenuItem{Label: label, Accelerator: accel, Click: func(_ *mygo.MenuItem, focused *mygo.Window) {
			if isComputerWindow(focused) {
				focused.Page().Reload()
			} else if h.App != nil {
				h.App.Client.Reconnect()
			}
		}}
	}
	closeWindow := role("Close Window", mygo.RoleClose)
	closeWindow.Accelerator = "Command+Shift+W"
	var browser *mygo.MenuItem
	if h.BrowserURL != "" {
		browser = &mygo.MenuItem{Label: "Open in the browser", Click: clicked(func() { openExternal(h.BrowserURL) })}
	}
	mygo.App.SetMenu(mygo.NewMenu([]*mygo.MenuItem{
		submenu(AppName,
			role("About "+AppName, mygo.RoleAbout),
			&mygo.MenuItem{Label: "Check for Updates…", Click: clicked(h.CheckUpdate)},
			mygo.Separator(),
			command("Settings…", "settings.open"),
			&mygo.MenuItem{Label: "Set Rove program…", Click: clicked(func() { go changeRoveProgram(h.Window()) })},
			mygo.Separator(),
			role("Services", mygo.RoleServices),
			mygo.Separator(),
			role("Hide "+AppName, mygo.RoleHide),
			role("Hide Others", mygo.RoleHideOthers),
			role("Show All", mygo.RoleUnhide),
			mygo.Separator(),
			role("Quit "+AppName, mygo.RoleQuit),
		),
		submenu("File",
			command("New Session", "task.new.global"),
			command("New Session Here", "chat.tab.new"),
			mygo.Separator(),
			command("Close Tab", "chat.tab.close"),
			closeWindow,
		),
		submenu("Edit",
			role("Undo", mygo.RoleUndo),
			role("Redo", mygo.RoleRedo),
			mygo.Separator(),
			role("Cut", mygo.RoleCut),
			role("Copy", mygo.RoleCopy),
			role("Paste", mygo.RolePaste),
			role("Select All", mygo.RoleSelectAll),
			mygo.Separator(),
			command("Find Session…", "sidebar.search.enter"),
		),
		submenu("View",
			command("Search Commands…", "palette.open"),
			command("Show or Hide Files", "workspace.filesToggle"),
			command("Split Right", "workspace.split.right"),
			command("Split Down", "workspace.split.down"),
			mygo.Separator(),
			reload("Reload", "CmdOrCtrl+R"),
			reload("Force Reload", "Shift+CmdOrCtrl+R"),
			mygo.Separator(),
			zoom("Actual Size", "Command+0", 0),
			zoomIn,
			zoom("Zoom Out", "Command+-", -1),
			mygo.Separator(),
			role("Toggle Full Screen", mygo.RoleToggleFullScreen),
		),
		submenu("Go",
			command("Inbox", "inbox.show"),
			command("Routines", "automations.open"),
			command("Next Session That Needs You", "attention.next"),
		),
		submenu("Window",
			role("Minimize", mygo.RoleMinimize),
			role("Zoom", mygo.RoleZoom),
			mygo.Separator(),
			command("Show Previous Tab", "chat.tab.cycle-prev"),
			command("Show Next Tab", "chat.tab.cycle-next"),
			mygo.Separator(),
			role("Bring All to Front", mygo.RoleFront),
		),
		submenu("Help",
			command("Keyboard Shortcuts", "help.open"),
			&mygo.MenuItem{Label: "Docs and shortcuts", Click: clicked(func() { openExternal(DocsURL) })},
			browser,
			&mygo.MenuItem{Label: "Show log file", Click: clicked(RevealLog)},
			&mygo.MenuItem{Label: "Export diagnostics…", Click: clicked(func() { go ExportDiagnostics(h.App, h.Window()) })},
		),
	}))
}
