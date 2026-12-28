//go:build automation

package main

/*
#include "attachments_check.h"
*/
import "C"

import (
	"encoding/base64"
	"encoding/json"
	"log"
	"os"
	"strings"
	"unsafe"

	"github.com/egoist/mygo"
)

// What a check does in place of a person: the system's dialog, a drag from
// Finder and a copy to the clipboard. Only test builds have it.
func init() {
	merge("attachment check", hostOps, map[string]func(string){"attach-check": attachCheck})
}

func attachCheck(arg string) {
	var q struct {
		Do              string
		Paths           []string
		Phase           int
		X, Y            float64
		PNG, Text, HTML string
		PNGFile         string
	}
	if err := json.Unmarshal([]byte(arg), &q); err != nil {
		log.Print(err)
		return
	}
	paths := C.CString(strings.Join(q.Paths, "\n"))
	switch q.Do {
	case "pictures":
		C.free(unsafe.Pointer(paths))
		win.Update(func() {
			held := 0
			for url := range loaded {
				if strings.HasPrefix(url, "blob:") {
					held++
				}
			}
			log.Print("blob pictures held: ", held)
		})
	case "dialog":
		defer C.free(unsafe.Pointer(paths))
		win.Update(func() {
			openFiles = func(o mygo.OpenDialogOptions) ([]string, error) {
				b, _ := json.Marshal(map[string]any{"multiple": o.Multiple, "filters": o.Filters})
				log.Print("file dialog asked: ", string(b))
				return q.Paths, nil
			}
		})
	case "drag":
		mygo.RunOnMain(func() {
			defer C.free(unsafe.Pointer(paths))
			C.checkDrag(unsafe.Pointer(win.NativeHandle()), C.int(q.Phase), C.double(q.X), C.double(q.Y), paths)
		})
	case "copy":
		png, _ := base64.StdEncoding.DecodeString(q.PNG)
		if q.PNGFile != "" {
			png, _ = os.ReadFile(q.PNGFile)
		}
		text, html := C.CString(q.Text), C.CString(q.HTML)
		mygo.RunOnMain(func() {
			defer C.free(unsafe.Pointer(paths))
			defer C.free(unsafe.Pointer(text))
			defer C.free(unsafe.Pointer(html))
			C.checkCopy(paths, unsafe.Pointer(unsafe.SliceData(png)), C.long(len(png)), text, html)
		})
	}
}
