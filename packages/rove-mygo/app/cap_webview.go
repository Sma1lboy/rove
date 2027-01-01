package main

/*
#include "webview_native.h"
*/
import "C"

import (
	"encoding/json"
	"log"
	"strings"
	"sync"
	"unsafe"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
)

// Web pages inside the window: frames (webview_frame.go) and the browser
// panel's tabs (webview_tab.go), in the system's web views. MyGo puts them
// under its own surface and paints a hole where one shows, so menus and dialogs
// cover them and they move, scroll and are cut with their element.
//
// A page is someone else's: it reaches no Go function, asks for no permission
// and has neither the app's cookies nor the bridge's token.
var webviews = capability{
	name: "web pages",
	host: map[string]func(string){
		"web-frame": withWeb(openFrame),
		"web-tell":  withWeb(func(q webAsk) { q.web.tell(q.Script) }),
		"web-back":  withWeb(func(q webAsk) { q.web.back = q.Color; q.web.view.SetBackgroundColor(q.Color) }),
		"web-tab":   withWeb(openTab),
		"web-go":    withWeb(goTab),
		"web-eval":  withWeb(evalTab),
		"web-shot":  withWeb(shootTab),
		"web-focus": withWeb(func(q webAsk) { q.web.view.Focus() }),
		"web-wheel": withWeb(func(q webAsk) {
			C.webWheelUp(unsafe.Pointer(q.web.view.Page().NativeHandle()), unsafe.Pointer(win.NativeHandle()), C.double(q.DX), C.double(q.DY))
		}),
		"web-end": withWeb(func(q webAsk) { q.web.end() }),
	},
	kinds: map[string]kind{"web": {nil, mountWeb}},
}

type webAsk struct {
	ID     int
	Req    int
	Origin string
	Script string
	URL    string
	Color  string
	Go     string
	Focus  bool
	DX, DY float64
	web    *web
}

type web struct {
	id     int
	view   *mygo.WebView
	mu     sync.Mutex
	queue  []string
	ready  bool
	busy   bool
	undo   func()
	origin string
	back   string
}

// Main thread only.
var webs = map[int]*web{}

func withWeb(do func(webAsk)) func(string) {
	return func(arg string) {
		var q webAsk
		if err := json.Unmarshal([]byte(arg), &q); err != nil {
			log.Print("web page: ", err)
			return
		}
		onWindow(func() {
			if q.web = webs[q.ID]; q.web != nil || q.Origin != "" {
				do(q)
			} else if q.Req != 0 {
				answerWeb(q.Req, nil, errNoWeb)
			}
		})
	}
}

func newWeb(q webAsk, options mygo.WebViewOptions) *web {
	options.Page.Untrusted = true
	view, err := win.NewWebView(options)
	if err != nil {
		log.Print("web page: ", err)
		return nil
	}
	w := &web{id: q.ID, view: view, origin: q.Origin}
	webs[q.ID] = w
	// Boxes here have no handlers MyGo knows of, so it has to be told that one
	// over a page takes the pointer.
	ctx.BoxesTakePointer()
	return w
}

func (w *web) end() {
	delete(webs, w.id)
	if w.undo != nil {
		w.undo()
	}
	w.view.Destroy()
}

// Scripts run in the order they were asked for, all that wait at once.
func (w *web) tell(script string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.queue = append(w.queue, script)
	w.runQueue()
}

func (w *web) runQueue() {
	if !w.ready || w.busy || len(w.queue) == 0 {
		return
	}
	w.busy = true
	scripts := strings.Join(w.queue, ";\n")
	w.queue = nil
	go func() {
		_, err := w.view.Page().Eval(scripts + ";\nreturn 0")
		if err != nil && !w.view.IsDestroyed() {
			log.Print("web page: ", err)
		}
		w.mu.Lock()
		defer w.mu.Unlock()
		w.busy = false
		w.runQueue()
	}()
}

func mountWeb(n *node, flags string, style s.Attr) {
	id, _, _ := strings.Cut(flags, ":")
	w := webs[atoi(id)]
	if w == nil {
		n.el = ui.Box().Style(style)
		return
	}
	focus, was := ui.NewSignal(false), false
	n.el = ui.WebView(w.view).Style(style).FocusBind(focus, true).OnKey(func(ev ui.KeyEvent) bool { return tabKey(w, ev) })
	ui.Effect(func() {
		if on := focus.Get(); on != was {
			was = on
			focusedOn(n.id, on)
		}
	})
}
