package main

import (
	"encoding/base64"
	"log"
	"os"
	"strings"

	"github.com/egoist/mygo/ui"
)

// blobURL takes the picture behind a URL.createObjectURL: "url id\n" for a file
// handed over, "url 0\n<base64>" for bytes of the page's. It decodes here, off
// the main thread and before the page's next batch of operations is read, so
// the image is there when an element asks for it.
func blobURL(arg string) {
	head, body, _ := strings.Cut(arg, "\n")
	url, from, _ := strings.Cut(head, " ")
	var b []byte
	var err error
	if id := atoi(from); id != 0 {
		handedMu.Lock()
		h := handedFiles[id]
		handedMu.Unlock()
		b, err = os.ReadFile(h.path)
	} else {
		b, err = base64.StdEncoding.DecodeString(body)
	}
	if err != nil {
		log.Print("picture: ", err)
		return
	}
	var image ui.ImageSource
	if svg, e := ui.ParseSVG(b); e == nil {
		image = svg
	} else if bitmap, e := ui.DecodeBitmap(b); e == nil {
		image = bitmap
	} else {
		log.Print("picture: ", e)
		return
	}
	win.Update(func() { loaded[url] = image })
}

func blobGone(url string) { win.Update(func() { delete(loaded, url) }) }
