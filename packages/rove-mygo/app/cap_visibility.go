package main

/*
#include "visibility.h"
*/
import "C"

import (
	"os"
	"unsafe"
)

var shownToPage = true

//export visibilityChanged
func visibilityChanged(visible C.int) {
	if on := visible != 0; on != shownToPage {
		shownToPage = on
		send(map[string]any{"t": "visible", "on": on})
	}
}

func sendFocus(on bool) { send(map[string]any{"t": "focused", "on": on}) }

var visibility = capability{
	name: "visibility",
	start: func() {
		win.OnFocus(func() { sendFocus(true) })
		win.OnBlur(func() { sendFocus(false) })
		quiet := 0
		if os.Getenv("ROVE_MYGO_QUIET") != "" {
			quiet = 1
		}
		C.watchVisibility(unsafe.Pointer(win.NativeHandle()), C.int(quiet))
	},
}
