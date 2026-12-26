package desktop

import (
	"context"
	"errors"
	"log"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"

	"rove-native/internal/bridge"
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
	client *bridge.Client
	window *mygo.Window
	origin string
}

func WatchComputers(client *bridge.Client) {
	computers.Lock()
	computers.client = client
	computers.Unlock()
	client.OnOpen(refreshComputers)
}

func refreshComputers() {
	computers.Lock()
	client := computers.client
	computers.Unlock()
	if client == nil {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Computers []Computer `json:"computers"`
		}
		if err := client.Request(ctx, "computers.list", nil, &reply); err != nil {
			log.Printf("computers.list: %v", err)
			return
		}
		computers.Lock()
		computers.list = reply.Computers
		computers.Unlock()
	}()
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
	win, previous := computers.window, computers.origin
	computers.Unlock()
	if win != nil && previous != origin {
		win.Destroy()
		win = nil
	}
	if win != nil {
		win.Page().LoadURL(target.String())
		win.Show()
		win.Focus()
		return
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
	computers.window, computers.origin = win, origin
	computers.Unlock()
}
