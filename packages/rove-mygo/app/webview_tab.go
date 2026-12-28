package main

/*
#include "webview_native.h"
*/
import "C"

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/url"
	"unsafe"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"
)

var errNoWeb = errors.New("the page is closed")

// What the desktop app keeps in "persist:rove-browser": the person's own
// sign-ins on the sites they open, apart from everything else.
var tabSession *mygo.Session

func openTab(q webAsk) {
	if tabSession == nil {
		if bundled {
			tabSession = mygo.NewSession("rove-browser")
		} else {
			tabSession = mygo.NewEphemeralSession()
		}
	}
	w := newWeb(q, mygo.WebViewOptions{Page: mygo.PageOptions{Session: tabSession, UserAgentSuffix: "Version/26.0 Safari/605.1.15", PinchZoom: true, SwipeNavigation: true}})
	if w == nil {
		return
	}
	page := w.view.Page()
	page.OnWillNavigate(func(e *mygo.NavigateEvent) {
		if !w.mayOpen(e.URL) {
			e.PreventDefault()
		}
	})
	page.SetWindowOpenHandler(func(r mygo.WindowOpenRequest) *mygo.WindowOptions {
		w.open(r.URL)
		return nil
	})
	native := unsafe.Pointer(page.NativeHandle())
	C.webWatch(native, C.int(w.id))
	w.undo = func() { C.webUnwatch(native) }
	w.open(q.URL)
}

// The bridge's own pages would be Rove inside Rove, as the desktop app says.
func (w *web) mayOpen(link string) bool {
	u, err := url.Parse(link)
	return err == nil && (u.Scheme == "http" || u.Scheme == "https") && u.Scheme+"://"+u.Host != w.origin
}

func (w *web) open(link string) {
	if w.mayOpen(link) {
		w.view.Page().LoadURL(link)
	}
}

func goTab(q webAsk) {
	page := q.web.view.Page()
	switch q.Go {
	case "back":
		page.GoBack()
	case "forward":
		page.GoForward()
	case "reload":
		page.Reload()
	default:
		q.web.open(q.URL)
	}
}

//export webState
func webState(id C.int, link, title *C.char, loading, back, forward C.int) {
	send(map[string]any{"t": "web-state", "id": int(id), "url": C.GoString(link), "title": C.GoString(title), "loading": loading != 0, "back": back != 0, "forward": forward != 0})
}

func answerWeb(req int, value any, err error) {
	said := map[string]any{"t": "web-answer", "req": req, "value": value}
	if err != nil {
		said["error"] = err.Error()
	}
	send(said)
}

func evalTab(q webAsk) {
	if q.Focus {
		q.web.view.Focus()
	}
	go func() {
		value, err := mygo.EvalAs[json.RawMessage](q.web.view.Page(), q.Script)
		answerWeb(q.Req, value, err)
	}()
}

func shootTab(q webAsk) {
	go func() {
		shot, err := q.web.view.CapturePage()
		answerWeb(q.Req, base64.StdEncoding.EncodeToString(shot), err)
	}()
}

// The keys the desktop app gives a page: reload, close, back and forward.
func tabKey(w *web, ev ui.KeyEvent) bool {
	if w.undo == nil || ev.Mods&^ui.Shift != ui.Super {
		return false
	}
	page, shift := w.view.Page(), ev.Mods&ui.Shift != 0
	switch {
	case ev.Key == ui.KeyR && shift:
		page.ReloadIgnoringCache()
	case ev.Key == ui.KeyR:
		page.Reload()
	case ev.Key == ui.KeyBracketLeft && !shift:
		page.GoBack()
	case ev.Key == ui.KeyBracketRight && !shift:
		page.GoForward()
	case ev.Key == ui.KeyW && !shift:
		send(map[string]any{"t": "web-close", "id": w.id})
	default:
		return false
	}
	return true
}
