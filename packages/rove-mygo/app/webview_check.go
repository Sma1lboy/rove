//go:build automation

package main

/*
#include "webview_check.h"
*/
import "C"

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"unsafe"
)

// What a check reads and does that a person sees and does: a page is drawn by
// the system, so neither the app's picture nor its input reaches it.
func init() {
	at := func(q webAsk) unsafe.Pointer { return unsafe.Pointer(q.web.view.Page().NativeHandle()) }
	merge("web page check", hostOps, map[string]func(string){
		"web-check": func(string) { onWindow(webFacts) },
		"web-hit": func(arg string) {
			var x, y float64
			fmt.Sscan(arg, &x, &y)
			onWindow(func() {
				js(fmt.Sprint("globalThis.__hit=", C.webHit(unsafe.Pointer(win.NativeHandle()), C.double(x), C.double(y))))
			})
		},
		"web-turn": withWeb(func(q webAsk) { C.webWheel(at(q), C.double(q.Req)) }),
		"web-see": withWeb(func(q webAsk) {
			go func() {
				shot, _ := q.web.view.CapturePage()
				js("__seen('" + base64.StdEncoding.EncodeToString(shot) + "')")
			}()
		}),
		"web-click": withWeb(func(q webAsk) {
			var x, y float64
			fmt.Sscan(q.Script, &x, &y)
			C.webClick(at(q), C.double(x), C.double(y))
		}),
	})
}

func webFacts() {
	type fact struct {
		ID, PID int
		At      [4]float64
		Shown   bool
		Opacity float64
		Back    string
	}
	facts := []fact{}
	for id, w := range webs {
		var out [6]C.double
		C.webPlace(unsafe.Pointer(w.view.Page().NativeHandle()), unsafe.Pointer(win.NativeHandle()), &out[0])
		f := fact{ID: id, PID: w.view.Page().ProcessID(), Shown: out[4] != 0, Opacity: float64(out[5]), Back: w.back}
		for i := range f.At {
			f.At[i] = float64(out[i])
		}
		facts = append(facts, f)
	}
	b, _ := json.Marshal(facts)
	js(fmt.Sprintf("globalThis.__webs={frames:%d,webs:%s}", frames, b))
}
