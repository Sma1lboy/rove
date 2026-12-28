//go:build automation

package main

/*
#include <stdbool.h>
#include <stdlib.h>
#include "accessibility_check.h"
*/
import "C"

import (
	"encoding/json"
	"log"
	"os"
	"strconv"
	"time"
	"unsafe"
)

func init() {
	merge("accessibility check", hostOps, map[string]func(string){"access-check": accessCheck})
}

//export accessQuestions
func accessQuestions() C.int { return C.int(accessCount) }

func accessCheck(arg string) {
	var q struct{ Do, To, Role, Name, Text string }
	if err := json.Unmarshal([]byte(arg), &q); err != nil {
		log.Print(err)
		return
	}
	onWindow(func() {
		if q.Do == "patience" {
			unaskedFor, _ = time.ParseDuration(q.Text)
			time.AfterFunc(unaskedFor, accessWatch)
		}
		window := unsafe.Pointer(win.NativeHandle())
		out := []byte("true")
		if q.Do == "tree" {
			tree := C.accessDump(window)
			out = []byte(C.GoString(tree))
			C.free(unsafe.Pointer(tree))
		} else if q.Do == "held" {
			out = []byte(strconv.Itoa(len(accessNow.nodes)))
		} else if q.Do == "outline" {
			rows := C.accessOutline(window)
			out = []byte(C.GoString(rows))
			C.free(unsafe.Pointer(rows))
		} else {
			role, name, do, text := C.CString(q.Role), C.CString(q.Name), C.CString(q.Do), C.CString(q.Text)
			defer C.free(unsafe.Pointer(role))
			defer C.free(unsafe.Pointer(name))
			defer C.free(unsafe.Pointer(do))
			defer C.free(unsafe.Pointer(text))
			if !C.accessDo(window, role, name, do, text) {
				out = []byte("false")
			}
		}
		if err := os.WriteFile(q.To+".part", out, 0o600); err == nil {
			os.Rename(q.To+".part", q.To)
		}
	})
}
