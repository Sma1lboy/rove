package main

/*
#include <stdlib.h>
#include "js_thread.h"
*/
import "C"

import (
	"os"
	"runtime"
	"runtime/debug"
	"runtime/pprof"
	"strconv"
	"sync"
	"time"
	"unsafe"
)

func jsStart(on func(op, arg string)) {

	debug.SetGCPercent(400)
	if latOn {
		C.latOnC()
	}
	C.jsStartC()
	if p := os.Getenv("ROVE_MYGO_CPU_PROFILE"); p != "" {
		go func() {
			time.Sleep(5 * time.Second)
			f, _ := os.Create(p)
			runtime.SetCPUProfileRate(2000)
			pprof.StartCPUProfile(f)
			time.Sleep(20 * time.Second)
			pprof.StopCPUProfile()
			f.Close()
		}()
	}
	go func() {
		for {
			m := C.nextMsg()
			op, arg := C.GoString(m.op), C.GoString(m.arg)
			C.free(unsafe.Pointer(m.op))
			C.free(unsafe.Pointer(m.arg))
			C.free(unsafe.Pointer(m))
			on(op, arg)
		}
	}()
}

func jsOpen() { C.jsOpenC() }

// js is for what runs once: JavaScriptCore keeps each script it has not seen
// before. What the page is told again and again goes through jsCall.
func js(src string) { C.post(C.CString(src)) }

func jsCall(fn, arg string) { C.call(C.CString(fn), C.CString(arg), 0) }

func jsCallAck(fn, arg string) { C.call(C.CString(fn), C.CString(arg), 1) }

func jsAnswer(s string) { C.answer(C.CString(s)) }

func jsBye() { C.byeC() }

const quiet = 5 * time.Second

var trimMu sync.Mutex

var trimWait *time.Timer

var trimHow = func() int {
	n, err := strconv.Atoi(os.Getenv("ROVE_MYGO_TRIM"))
	if err != nil {
		return 1
	}
	return n
}()

func active() {
	if trimHow == 0 {
		return
	}
	trimMu.Lock()
	defer trimMu.Unlock()
	if trimWait == nil {
		trimWait = time.AfterFunc(quiet, trim)
	} else {
		trimWait.Reset(quiet)
	}
}

func trim() {
	jsCall("__rest", "0")
	C.trimC(C.int(trimHow))
	debug.FreeOSMemory()
	debug.FreeOSMemory()
}
