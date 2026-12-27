package desktop

import (
	"errors"
	"log"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"

	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type Computer struct {
	Server string `json:"server"`
	Code   string `json:"code"`
	Token  string `json:"token"`
	Name   string `json:"name,omitempty"`
}

var computers struct {
	sync.Mutex
	list   []Computer
	app    *state.App
	window *mygo.Window
	shown  string
}

func WatchComputers(app *state.App) {
	computers.Lock()
	computers.app = app
	computers.Unlock()
	app.Client.OnOpen(refreshComputers)
}

func refreshComputers() {
	computers.Lock()
	app := computers.app
	computers.Unlock()
	if app == nil {
		return
	}
	type reply struct {
		Computers []Computer `json:"computers"`
	}
	kit.Go(app, 15*time.Second, "computers.list", nil, func(out reply, err error) {
		if err != nil {
			log.Printf("computers.list: %v", err)
			return
		}
		computers.Lock()
		computers.list = out.Computers
		computers.Unlock()
	})
}

func SavedComputers() []Computer {
	refreshComputers()
	computers.Lock()
	defer computers.Unlock()
	return computers.list
}

func OpenComputer(raw string) error {
	target, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || target.Host == "" || (target.Scheme != "https" && target.Scheme != "http") {
		return errors.New("desktop: only http or https addresses can be opened")
	}
	log.Printf("opening a paired computer at %s://%s", target.Scheme, target.Host)
	mygo.RunOnMain(func() { showComputer(target) })
	return nil
}

func isComputerWindow(w *mygo.Window) bool {
	computers.Lock()
	defer computers.Unlock()
	return w != nil && w == computers.window
}

func OpenURL(raw string) error {
	target, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || (target.Scheme != "https" && target.Scheme != "http" && target.Scheme != "mailto") {
		return errors.New("desktop: only http, https or mailto links can be opened")
	}
	return mygo.Shell.OpenExternal(target.String())
}

func showComputer(target *url.URL) {
	origin := target.Scheme + "://" + target.Host
	computers.Lock()
	win, previous := computers.window, computers.shown
	computers.Unlock()
	if win != nil {
		if previous == target.String() {
			win.Show()
			if !NoFocus() {
				win.Focus()
			}
			return
		}
		win.Destroy()
	}
	win = mygo.NewWindow(mygo.WindowOptions{
		Title:        AppName,
		Width:        1200,
		Height:       800,
		DisableFocus: NoFocus(),
		URL:          target.String(),
		Page:         mygo.PageOptions{Untrusted: true},
	})
	leave := func(raw string) {
		if u, err := url.Parse(raw); err == nil && (u.Scheme == "http" || u.Scheme == "https" || u.Scheme == "mailto") {
			openExternal(u.String())
		}
	}
	win.Page().OnWillNavigate(func(e *mygo.NavigateEvent) {
		if u, err := url.Parse(e.URL); err != nil || u.Scheme+"://"+u.Host != origin {
			e.PreventDefault()
			leave(e.URL)
		}
	})
	win.Page().SetWindowOpenHandler(func(r mygo.WindowOpenRequest) *mygo.WindowOptions {
		leave(r.URL)
		return nil
	})
	win.OnClosed(func() {
		computers.Lock()
		if computers.window == win {
			computers.window = nil
		}
		computers.Unlock()
	})
	computers.Lock()
	computers.window, computers.shown = win, target.String()
	computers.Unlock()
}
