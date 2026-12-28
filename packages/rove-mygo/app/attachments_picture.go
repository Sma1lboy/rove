package main

/*
#cgo LDFLAGS: -framework ImageIO -framework CoreGraphics -framework Foundation
#include "attachments_picture.h"
*/
import "C"

import (
	"encoding/base64"
	"encoding/json"
	"unsafe"
)

const thumbShortSide = 112

func filePicture(arg string) {
	var q struct {
		Req, ID int
		Data    string
	}
	if json.Unmarshal([]byte(arg), &q) != nil {
		return
	}
	go func() {
		reply := map[string]any{"t": "file-picture", "req": q.Req}
		var path *C.char
		data, _ := base64.StdEncoding.DecodeString(q.Data)
		if q.ID != 0 {
			handedMu.Lock()
			h := handedFiles[q.ID]
			handedMu.Unlock()
			if h.path != "" {
				path = C.CString(h.path)
				defer C.free(unsafe.Pointer(path))
			}
			data = h.data
		}
		var w, h C.int
		var png unsafe.Pointer
		var size C.long
		if (path != nil || len(data) > 0) && C.thumbnail(path, unsafe.Pointer(unsafe.SliceData(data)), C.long(len(data)), thumbShortSide, &w, &h, &png, &size) != 0 {
			defer C.free(png)
			reply["width"], reply["height"] = int(w), int(h)
			reply["url"] = "data:image/png;base64," + base64.StdEncoding.EncodeToString(C.GoBytes(png, C.int(size)))
		}
		send(reply)
	}()
}
