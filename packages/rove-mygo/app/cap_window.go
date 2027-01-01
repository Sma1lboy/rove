package main

/*
#include "window_drag.h"
*/
import "C"

import (
	"unsafe"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"
)

var windowState = capability{
	name: "window",
	start: func() {
		if bundled {
			win.OnEnterFullScreen(func() { send(map[string]any{"t": "full", "on": true}) })
			win.OnLeaveFullScreen(func() { send(map[string]any{"t": "full", "on": false}) })
		}
		mygo.Theme.OnUpdated(func() { send(map[string]any{"t": "scheme", "dark": mygo.Theme.IsDark()}) })
	},
}

const titleStrip = 34

func dragsWindow(ev ui.InputEvent, at int) bool {
	if !bundled || ev.Kind != ui.InputPointerDown || ev.Button != 0 || ev.Y >= titleStrip || typing != 0 && at == typing {
		return false
	}
	for n := nodes[at]; n != nil; n = nodes[n.up] {
		if n.raw["nd"] != nil || n.raw["cu"] == "pointer" {
			return false
		}
	}
	C.dragWindow(unsafe.Pointer(win.NativeHandle()), C.int(ev.Clicks))
	return true
}
