package main

import (
	"encoding/json"
	"log"
	"regexp"

	"github.com/egoist/mygo"
)

var clipboard = capability{
	name: "clipboard and links",
	host: map[string]func(string){
		"clip": func(text string) { mygo.RunOnMain(func() { mygo.Clipboard.WriteText(text) }) },
		"paste": func(id string) {
			mygo.RunOnMain(func() {
				b, _ := json.Marshal(mygo.Clipboard.ReadText())
				js("__pasted(" + id + "," + string(b) + ")")
			})
		},
		"open": func(link string) {
			if !webLink.MatchString(link) {
				log.Print("link not opened: ", link)
				return
			}
			mygo.RunOnMain(func() { mygo.Shell.OpenExternal(link) })
		},
	},
}

var webLink = regexp.MustCompile(`^(https?|mailto):`)
