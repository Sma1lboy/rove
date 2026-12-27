package browser

import (
	"os"
	"slices"
	"strings"

	"github.com/egoist/mygo"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func startReceiver() {
	if strings.TrimSpace(os.Getenv("ROVE_DESKTOP_BROWSER_SOCKET_PATH")) == "" {
		return
	}
	mygo.App.OnWindowCreated(func(win *mygo.Window) {
		if win == nil {
			return
		}
		managersMu.Lock()
		m := pending
		if m == nil {
			m = newManager(nil)
			m.hasLoop = true
			pending = m
		} else if m.window != nil {
			managersMu.Unlock()
			return
		}
		m.window = win
		m.winHooked = true
		managersMu.Unlock()
		win.OnClosed(func() { m.shutdown() })
		m.startIPC()
	})
}

func Register(r *feature.Registry) {
	registerComposerBridge(r)
	r.AddPanel(feature.Panel{
		ID:    "browser",
		Title: func() string { return i18n.T("browser.panelTitle") },
		Icon:  "world",
		View:  viewBrowser,
	})
	r.AddCommand(feature.Command{
		ID:       "panel.browser",
		Title:    func() string { return i18n.T("browser.cmdBrowser") },
		Keywords: "browser web panel",
		Run: func(app *state.App) {
			if app.RightPanel.Peek() == "browser" {
				app.RightPanel.Set("")
			} else {
				app.RightPanel.Set("browser")
			}
		},
	})
	r.SetURLOpener(openURL)
	startReceiver()
}

// openURL shows url in the task's browser panel, on the tab already there if
// there is one. It refuses what the address bar refuses.
func openURL(app *state.App, taskID, raw string) bool {
	url, problem := normalizeURL(raw)
	if taskID == "" || url == "" || problem != "" {
		return false
	}
	m := managerFor(app)
	sess := m.sessionFor(taskID)
	at := slices.IndexFunc(sess.list(), func(t *tabState) bool { return t.cur().URL == url })
	if at >= 0 {
		sess.active.Set(sess.list()[at].id)
	} else if _, err := m.newTab(sess, url, ownerHuman, true); err != nil {
		return false
	}
	app.RightPanel.Set("browser")
	return true
}
