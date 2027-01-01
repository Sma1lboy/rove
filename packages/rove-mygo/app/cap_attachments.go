package main

import (
	"encoding/json"
	"log"
	"strings"

	"github.com/egoist/mygo"
)

var attachments = capability{
	name: "attachments",
	host: map[string]func(string){
		"file-pick":    filePick,
		"file-read":    fileRead,
		"file-picture": filePicture,
		"file-url":     blobURL,
		"file-url-end": blobGone,
	},
	frame: attachFrame,
	quit:  dropPasted,
}

var openFiles = func(o mygo.OpenDialogOptions) ([]string, error) { return mygo.Dialog.Open(o) }

func filePick(arg string) {
	var q struct {
		Req      int    `json:"req"`
		Multiple bool   `json:"multiple"`
		Accept   string `json:"accept"`
	}
	if json.Unmarshal([]byte(arg), &q) != nil {
		return
	}
	go func() {
		paths, err := openFiles(mygo.OpenDialogOptions{Parent: win, Multiple: q.Multiple, Filters: filtersOf(q.Accept)})
		if err != nil {
			log.Print("file dialog: ", err)
		}
		if !q.Multiple && len(paths) > 1 {
			paths = paths[:1]
		}
		send(map[string]any{"t": "file-picked", "req": q.Req, "files": handOver(paths)})
	}()
}

func filtersOf(accept string) []mygo.FileFilter {
	var f mygo.FileFilter
	for _, a := range strings.Split(accept, ",") {
		a = strings.TrimSpace(a)
		switch {
		case strings.HasPrefix(a, "."):
			f.Extensions = append(f.Extensions, a)
		case strings.Contains(a, "/"):
			f.MIMETypes = append(f.MIMETypes, a)
		}
	}
	if f.Extensions == nil && f.MIMETypes == nil {
		return nil
	}
	return []mygo.FileFilter{f}
}
