package desktop

import (
	"context"
	"log"
	"net/url"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"

	"rove-native/internal/feature"
	"rove-native/internal/state"
)

type MenuHost struct {
	App       *state.App
	Reg       *feature.Registry
	BridgeURL string
	Zoom      func(step int)
	Window    func() *mygo.Window
}

type MenuController struct {
	host MenuHost
	mu   sync.Mutex
	keys map[string]string
}

var macMenuDefaults = map[string]string{
	"palette.open":          "cmd+k",
	"settings.open":         "cmd+,",
	"task.new.global":       "cmd+n",
	"help.open":             "cmd+/",
	"workspace.filesToggle": "",
	"inbox.show":            "",
	"automations.open":      "",
	"attention.next":        "cmd+j",
	"sidebar.search.enter":  "cmd+f",
	"chat.tab.cycle-prev":   "cmd+[",
	"chat.tab.cycle-next":   "cmd+]",
}

var sharedMenuDefaults = map[string]string{
	"palette.open":          "",
	"settings.open":         "",
	"task.new.global":       "",
	"help.open":             "f1",
	"workspace.filesToggle": "",
	"inbox.show":            "",
	"automations.open":      "",
	"attention.next":        "f7",
	"sidebar.search.enter":  "/",
	"chat.tab.cycle-prev":   "ctrl+[",
	"chat.tab.cycle-next":   "ctrl+]",
}

func InstallMenu(host MenuHost) *MenuController {
	c := &MenuController{host: host, keys: map[string]string{}}
	for id, chord := range macMenuDefaults {
		c.keys[id] = chord
	}
	c.Build()
	host.App.Client.OnOpen(c.fetchKeys)
	mygo.App.OnDidBecomeActive(c.fetchKeys)
	return c
}

type menuKeyRow struct {
	ID   string   `json:"id"`
	Keys []string `json:"keys"`
}

func resolveMenuKeys(rows []menuKeyRow) map[string]string {
	next := map[string]string{}
	for id, chord := range macMenuDefaults {
		next[id] = chord
	}
	for _, row := range rows {
		if len(row.Keys) == 0 {
			continue
		}
		if _, ok := macMenuDefaults[row.ID]; !ok {
			continue
		}
		chord := row.Keys[0]
		if shared, ok := sharedMenuDefaults[row.ID]; ok && chord == shared && macMenuDefaults[row.ID] != "" {
			chord = macMenuDefaults[row.ID]
		} else if runtime.GOOS == "darwin" {
			chord = macDesktopChord(chord)
		}
		next[row.ID] = chord
	}
	return next
}

func (c *MenuController) fetchKeys() {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Rows []menuKeyRow `json:"rows"`
		}
		if err := c.host.App.Client.Request(ctx, "keybindings.get", nil, &reply); err != nil {
			log.Printf("[rove-native] keybindings.get: %v", err)
			return
		}
		next := resolveMenuKeys(reply.Rows)
		c.mu.Lock()
		c.keys = next
		c.mu.Unlock()
		c.host.App.Post(c.Build)
	}()
}

func macDesktopChord(chord string) string {
	if chord == "ctrl+q" || chord == "ctrl+c" {
		return chord
	}
	if strings.HasPrefix(chord, "ctrl+") {
		return "cmd+" + strings.TrimPrefix(chord, "ctrl+")
	}
	return chord
}

func accelerator(chord string) string {
	chord = strings.TrimSpace(chord)
	if chord == "" {
		return ""
	}
	parts := strings.Split(chord, "+")
	key := parts[len(parts)-1]
	mods := parts[:len(parts)-1]
	modMap := map[string]string{"cmd": "Command", "ctrl": "Control", "alt": "Alt", "shift": "Shift"}
	if runtime.GOOS != "darwin" {
		modMap["cmd"] = "CmdOrCtrl"
	}
	var out []string
	for _, mod := range mods {
		name, ok := modMap[strings.ToLower(mod)]
		if !ok {
			return ""
		}
		out = append(out, name)
	}
	named := map[string]string{
		"return": "Return", "enter": "Return", "space": "Space", "escape": "Esc",
		"tab": "Tab", "up": "Up", "down": "Down", "left": "Left", "right": "Right",
		"pageup": "PageUp", "pagedown": "PageDown", "plus": "Plus", "backspace": "Backspace",
		"delete": "Delete",
	}
	lower := strings.ToLower(key)
	if v, ok := named[lower]; ok {
		key = v
	} else if strings.HasPrefix(lower, "f") && len(lower) <= 3 {
		key = strings.ToUpper(key)
	} else if len([]rune(key)) == 1 {
		if key == "=" {
			key = "="
		} else {
			key = strings.ToUpper(key)
		}
	} else {
		return ""
	}
	out = append(out, key)
	return strings.Join(out, "+")
}

func (c *MenuController) accel(id string) string {
	c.mu.Lock()
	chord := c.keys[id]
	c.mu.Unlock()
	return accelerator(chord)
}

func (c *MenuController) Build() {
	app := c.host.App
	reg := c.host.Reg
	setPage := func(id string) func(*mygo.MenuItem, *mygo.Window) {
		return func(*mygo.MenuItem, *mygo.Window) {
			app.Post(func() { app.Page.Set(id) })
		}
	}
	runCommand := func(id string) func(*mygo.MenuItem, *mygo.Window) {
		return func(*mygo.MenuItem, *mygo.Window) {
			cmd, ok := reg.Command(id)
			if !ok {
				return
			}
			app.Post(func() { cmd.Run(app) })
		}
	}
	hasPage := func(id string) bool {
		_, ok := reg.Page(id)
		return ok
	}
	commandItem := func(label, bindingID string, click func(*mygo.MenuItem, *mygo.Window)) *mygo.MenuItem {
		return &mygo.MenuItem{Label: label, Accelerator: c.accel(bindingID), Click: click}
	}
	external := func(raw string) func(*mygo.MenuItem, *mygo.Window) {
		return func(*mygo.MenuItem, *mygo.Window) {
			go func() {
				if err := mygo.Shell.OpenExternal(raw); err != nil {
					log.Printf("[rove-native] open %s: %v", Redact(raw), err)
				}
			}()
		}
	}

	appItems := []*mygo.MenuItem{
		{Role: mygo.RoleAbout},
		mygo.Separator(),
	}
	if hasPage("settings") {
		appItems = append(appItems, commandItem("Settings…", "settings.open", setPage("settings")))
	}
	appItems = append(appItems,
		&mygo.MenuItem{Label: "Set Rove program…", Click: func(*mygo.MenuItem, *mygo.Window) {
			go ChooseRoveProgram(c.host.Window())
		}},
		mygo.Separator(),
		&mygo.MenuItem{Role: mygo.RoleServices},
		mygo.Separator(),
		&mygo.MenuItem{Role: mygo.RoleHide},
		&mygo.MenuItem{Role: mygo.RoleHideOthers},
		&mygo.MenuItem{Role: mygo.RoleUnhide},
		mygo.Separator(),
		&mygo.MenuItem{Role: mygo.RoleQuit},
	)

	fileItems := []*mygo.MenuItem{}
	if hasPage("new-session") {
		fileItems = append(fileItems, commandItem("New Session", "task.new.global", setPage("new-session")))
		fileItems = append(fileItems, mygo.Separator())
	}
	fileItems = append(fileItems, &mygo.MenuItem{Role: mygo.RoleClose, Accelerator: "Command+Shift+W"})

	editItems := []*mygo.MenuItem{
		{Role: mygo.RoleUndo},
		{Role: mygo.RoleRedo},
		mygo.Separator(),
		{Role: mygo.RoleCut},
		{Role: mygo.RoleCopy},
		{Role: mygo.RolePaste},
		{Role: mygo.RoleSelectAll},
	}

	viewItems := []*mygo.MenuItem{
		commandItem("Search Commands…", "palette.open", runCommand("shell.command-palette")),
	}
	if _, ok := reg.Command("panel.files"); ok {
		viewItems = append(viewItems, commandItem("Show or Hide Files", "workspace.filesToggle", runCommand("panel.files")))
	}
	viewItems = append(viewItems, mygo.Separator())
	viewItems = append(viewItems,
		&mygo.MenuItem{Label: "Actual Size", Accelerator: accelerator("cmd+0"), Click: func(*mygo.MenuItem, *mygo.Window) {
			if c.host.Zoom != nil {
				c.host.Zoom(0)
			}
		}},
		&mygo.MenuItem{Label: "Zoom In", Accelerator: accelerator("cmd+plus"), Click: func(*mygo.MenuItem, *mygo.Window) {
			if c.host.Zoom != nil {
				c.host.Zoom(1)
			}
		}},
		&mygo.MenuItem{Label: "Zoom Out", Accelerator: accelerator("cmd+-"), Click: func(*mygo.MenuItem, *mygo.Window) {
			if c.host.Zoom != nil {
				c.host.Zoom(-1)
			}
		}},
		mygo.Separator(),
		&mygo.MenuItem{Role: mygo.RoleToggleFullScreen},
	)

	goItems := []*mygo.MenuItem{}
	if hasPage("inbox") {
		goItems = append(goItems, commandItem("Inbox", "inbox.show", setPage("inbox")))
	}
	if hasPage("routines") {
		goItems = append(goItems, commandItem("Routines", "automations.open", setPage("routines")))
	}
	goItems = append(goItems, commandItem("Next Session That Needs You", "attention.next", func(*mygo.MenuItem, *mygo.Window) {
		app.Post(func() { NextAttention(app) })
	}))

	windowItems := []*mygo.MenuItem{
		{Role: mygo.RoleMinimize},
		{Role: mygo.RoleZoom},
		mygo.Separator(),
		{Role: mygo.RoleFront},
	}

	helpItems := []*mygo.MenuItem{
		{Label: "Docs and shortcuts", Click: external(DocsURL)},
	}
	if c.host.BridgeURL != "" {
		helpItems = append(helpItems, &mygo.MenuItem{Label: "Open in the browser", Click: external(c.host.BridgeURL)})
	}
	helpItems = append(helpItems,
		&mygo.MenuItem{Label: "Show log file", Click: func(*mygo.MenuItem, *mygo.Window) { RevealLog() }},
		&mygo.MenuItem{Label: "Export diagnostics…", Click: func(*mygo.MenuItem, *mygo.Window) {
			go ExportDiagnostics(c.host.App, c.host.BridgeURL, c.host.Window())
		}},
	)

	items := []*mygo.MenuItem{
		{Label: AppName, Submenu: appItems},
		{Label: "File", Submenu: fileItems},
		{Label: "Edit", Submenu: editItems},
		{Label: "View", Submenu: viewItems},
		{Label: "Go", Submenu: goItems},
		{Label: "Window", Submenu: windowItems},
		{Label: "Help", Submenu: helpItems},
	}
	mygo.App.SetMenu(mygo.NewMenu(items))
}

func BridgeHTTPURL(raw string) string {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Host == "" {
		return ""
	}
	switch u.Scheme {
	case "ws":
		u.Scheme = "http"
	case "wss":
		u.Scheme = "https"
	case "http", "https":
	default:
		return ""
	}
	u.Path = strings.TrimSuffix(u.Path, "/ws")
	u.Path = strings.TrimSuffix(u.Path, "/")
	u.RawQuery = ""
	u.Fragment = ""
	return u.String()
}
