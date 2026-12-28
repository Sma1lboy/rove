package main

import (
	_ "embed"
	"encoding/json"

	"github.com/egoist/mygo"
)

//go:embed webview_shell.js
var frameScript string

//go:embed webview_wheel.js
var wheelScript string

// The policy the bridge sends with Rove's own page, which a srcdoc or blob
// frame takes over from the page around it (rove-bridge, web-static.ts). The
// page around a frame connects to nothing.
const frameShell = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' https:; connect-src 'none'; worker-src 'self' blob:; frame-src https: http://localhost:* http://127.0.0.1:* 'self' blob:; base-uri 'none'; form-action 'none'"><style>html,body{margin:0;height:100%;overflow:hidden;background:transparent}iframe{position:absolute;inset:0;width:100%;height:100%;border:0;color-scheme:inherit}</style>`

// Kept in memory only, and gone with the last frame.
var frameSession *mygo.Session

func openFrame(q webAsk) {
	if frameSession == nil {
		frameSession = mygo.NewEphemeralSession()
	}
	w := newWeb(q, mygo.WebViewOptions{Transparent: true, Page: mygo.PageOptions{Session: frameSession, PreloadScript: wheelScript, PreloadAllFrames: true}})
	if w == nil {
		return
	}
	page := w.view.Page()
	page.OnWillNavigate(func(e *mygo.NavigateEvent) { e.PreventDefault() })
	page.SetWindowOpenHandler(func(r mygo.WindowOpenRequest) *mygo.WindowOptions {
		if r.UserInitiated {
			hostOps["open"](r.URL)
		}
		return nil
	})
	page.OnDOMReady(func() {
		go func() {
			if _, err := page.Eval(frameScript + ";\nreturn 0"); err != nil {
				return
			}
			send(map[string]any{"t": "web-ready", "id": w.id})
			w.mu.Lock()
			w.ready = true
			w.runQueue()
			w.mu.Unlock()
			w.listen()
		}()
	})
	load := func() { page.LoadHTML(frameShell, w.origin+"/") }
	page.OnRenderProcessGone(func(string) {
		w.mu.Lock()
		w.ready, w.queue = false, nil
		w.mu.Unlock()
		load()
	})
	load()
}

func (w *web) listen() {
	for {
		said, err := mygo.EvalAs[string](w.view.Page(), "__rove.next()")
		if err != nil {
			return
		}
		send(map[string]any{"t": "web-said", "id": w.id, "l": json.RawMessage(said)})
	}
}
