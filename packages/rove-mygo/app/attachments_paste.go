package main

import (
	"log"
	"os"
	"path/filepath"
	"slices"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/transfer"
)

var pasteRoot string

// pastedFile puts a pasted picture on disk until the app quits.
func pastedFile(b []byte) (string, error) {
	var err error
	if pasteRoot == "" {
		if pasteRoot, err = os.MkdirTemp("", "rove-pasted-"); err != nil {
			return "", err
		}
	}
	dir, err := os.MkdirTemp(pasteRoot, "")
	if err != nil {
		return "", err
	}
	path := filepath.Join(dir, "image.png")
	return path, os.WriteFile(path, b, 0o600)
}

func dropPasted() {
	if pasteRoot != "" {
		os.RemoveAll(pasteRoot)
	}
}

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
		path, err := pastedFile(b)
		if err != nil {
			log.Print("paste: ", err)
			return false
		}
		files = handOver([]string{path})
		text = mygo.Clipboard.ReadText()
		html = slices.Contains(formats, transfer.HTML)
	}
	if len(files) == 0 {
		return false
	}
	sendWait(map[string]any{"t": "file-paste", "i": at, "files": files, "text": text, "html": html})
	return true
}
