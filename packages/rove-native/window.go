package main

import (
	"log"
	"net/url"
	"os"
	"strings"
	"sync"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/desktop"
	"rove-native/internal/feature/update"
	"rove-native/internal/features"
	"rove-native/internal/shell"
	"rove-native/internal/state"
)

var running struct {
	sync.Mutex
	window *mygo.Window
	app    *state.App
	stop   func()
}

func currentWindow() *mygo.Window {
	running.Lock()
	defer running.Unlock()
	return running.window
}

func showWindow() {
	win := currentWindow()
	if win == nil {
		return
	}
	win.Show()
	if win.IsMinimized() {
		win.Restore()
	}
	if !desktop.NoFocus() {
		win.Focus()
	}
}

func browserURL(raw string) string {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Host == "" {
		return ""
	}
	u.Scheme = strings.Replace(u.Scheme, "ws", "http", 1)
	u.Path = strings.TrimSuffix(strings.TrimSuffix(u.Path, "/ws"), "/")
	u.RawQuery, u.Fragment = "", ""
	return u.String()
}

func menuHost() desktop.MenuHost {
	return desktop.MenuHost{
		Window:      currentWindow,
		Show:        showWindow,
		Zoom:        desktop.Zoom,
		CheckUpdate: func() { go desktop.CheckForUpdate(currentWindow(), true) },
	}
}

func installBootMenu() { desktop.InstallMenu(menuHost()) }

func openApp(started bridge.Boot) {
	log.Printf("bridge up on %s", browserURL(started.Config.URL))
	mygo.RunOnMain(func() {
		defaultStateDir()
		reg := features.New()
		app := state.New(started.Config, os.Getenv("ROVE_NATIVE_LOCALE"), reg.InitialPage())
		update.WatchWhatsNew(app)
		desktop.RegisterNotifications(app, reg)
		view := shell.View(app, reg)
		win := mygo.NewWindow(mygo.WindowOptions{
			Title:                desktop.AppName,
			Width:                1440,
			Height:               900,
			MinWidth:             900,
			MinHeight:            600,
			StateKey:             "rove-native-main",
			TitleBarStyle:        mygo.TitleBarHiddenInset,
			TrafficLightPosition: &mygo.Point{X: 14, Y: 13},
			DisableFocus:         desktop.NoFocus(),
			Content:              ui.View(desktop.Frame(app, view)),
		})
		running.Lock()
		running.window, running.app, running.stop = win, app, started.Stop
		running.Unlock()
		desktop.SetActiveWindow(win)
		host := menuHost()
		host.App, host.Reg, host.BrowserURL = app, reg, browserURL(started.Config.URL)
		desktop.InstallMenu(host)
		hideOnClose(win)
		win.OnFileDrop(func(e *mygo.FileDropEvent) { desktop.HandleDroppedPaths(e.Paths) })
		desktop.DeliverDrops(app, showWindow)
		desktop.WatchComputers(app)
		desktop.StartSnapshot(app, showWindow)
		desktop.WatchUpdates(currentWindow)
	})
}

func hideOnClose(win *mygo.Window) {
	win.OnClose(func(e *mygo.CloseEvent) {
		if e.Quitting {
			return
		}
		e.PreventDefault()
		if !win.IsFullScreen() {
			win.Hide()
			return
		}
		var off func()
		off = win.OnLeaveFullScreen(func() {
			off()
			win.Hide()
		})
		win.SetFullScreen(false)
	})
}

func shutDown() {
	desktop.Stop()
	running.Lock()
	app, stop := running.app, running.stop
	running.Unlock()
	if app != nil {
		desktop.ClearActiveWindow()
		app.Close()
		stop()
	}
}
