package main

/*
#cgo LDFLAGS: -framework AVFoundation -framework CoreMedia
#include "media.h"
*/
import "C"

import (
	"encoding/json"
	"log"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strings"
	"unsafe"

	"github.com/egoist/mygo/ui"
)

var media = capability{
	name:  "media",
	host:  map[string]func(string){"media": mediaOp},
	frame: mediaFrame,
}

// The controls the page draws take this much of a video's box.
const mediaControls = 36

type picture struct {
	node int
	at   [2]ui.Rect
}

var pictures = map[int]*picture{}

// Checks must not make a sound.
var mediaMute = os.Getenv("ROVE_MYGO_QUIET") != ""

func mediaSource(src string) string {
	if strings.HasPrefix(src, "asset:") {
		name, _, _ := strings.Cut(src, "?")
		return filepath.Join(os.Getenv("ROVE_MYGO_JS"), "assets", path.Base(name))
	}
	if u, err := url.Parse(src); err == nil && (u.Scheme == "http" || u.Scheme == "https") {
		return src
	}
	return ""
}

func mediaOp(arg string) {
	var q struct {
		ID     int
		Do     string
		Src    string
		At     float64
		Volume float64
		Muted  bool
		Node   int
	}
	if err := json.Unmarshal([]byte(arg), &q); err != nil {
		log.Print("media: ", err)
		return
	}
	id := C.int(q.ID)
	switch q.Do {
	case "load":
		src := mediaSource(q.Src)
		if src == "" {
			send(map[string]any{"t": "media", "id": q.ID, "k": "error", "a": 4})
			return
		}
		c := C.CString(src)
		defer C.free(unsafe.Pointer(c))
		C.medLoad(id, c, flag(mediaMute))
	case "play":
		C.medPlay(id)
	case "pause":
		C.medPause(id)
	case "seek":
		C.medSeek(id, C.double(q.At))
	case "volume":
		C.medVolume(id, C.double(q.Volume), flag(q.Muted))
	case "free":
		delete(pictures, q.ID)
		C.medFree(id)
	case "picture":
		onWindow(func() { pictures[q.ID] = &picture{node: q.Node} })
	}
}

func flag(b bool) C.int {
	if b {
		return 1
	}
	return 0
}

func mediaFrame() {
	for id, p := range pictures {
		var box, clip ui.Rect
		if g := look(p.node); g.open {
			box = g.box
			box.H -= mediaControls
			clip = box
			if g.clipped {
				clip = clip.Intersect(g.clip)
			}
		}
		if now := [2]ui.Rect{box, clip}; now != p.at {
			p.at = now
			C.medPlace(C.int(id), unsafe.Pointer(win.NativeHandle()), C.double(box.X), C.double(box.Y), C.double(box.W), C.double(box.H),
				C.double(clip.X), C.double(clip.Y), C.double(clip.W), C.double(clip.H))
		}
	}
}

//export mediaEvent
func mediaEvent(id C.int, kind *C.char, a, b, c C.double) {
	k := C.GoString(kind)
	if k != "time" {
		log.Printf("media %d: %s %.2f %.2f %.2f", int(id), k, float64(a), float64(b), float64(c))
	}
	send(map[string]any{"t": "media", "id": int(id), "k": k, "a": float64(a), "b": float64(b), "c": float64(c)})
}
