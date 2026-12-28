package main

import (
	"log"
	"slices"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/transfer"
)

// pasteFiles takes a paste that holds files or a picture and gives it to the
// page as a paste event; a paste of text alone stays the field's own.
func pasteFiles(at int) bool {
	formats := mygo.Clipboard.Formats()
	if !slices.Contains(formats, transfer.FileList) && !slices.Contains(formats, transfer.PNG) {
		return false
	}
	files := []fileInfo{}
	text, html := "", false
	var paths []string
	if slices.Contains(formats, transfer.FileList) {
		var err error
		if paths, err = mygo.Clipboard.ReadFiles(); err != nil {
			log.Print("paste: ", err)
		}
	}
	if len(paths) > 0 {
		files = handOver(paths)
	} else if slices.Contains(formats, transfer.PNG) {
		b, err := mygo.Clipboard.ReadFormat(transfer.PNG)
		if err != nil {
			log.Print("paste: ", err)
			return false
		}
		files = append(files, keep(handed{data: b, size: int64(len(b))}, "image.png"))
		text = mygo.Clipboard.ReadText()
		html = slices.Contains(formats, transfer.HTML)
	}
	if len(files) == 0 {
		return false
	}
	sendWait(map[string]any{"t": "file-paste", "i": at, "files": files, "text": text, "html": html})
	return true
}
