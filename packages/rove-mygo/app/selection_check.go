//go:build automation

package main

import (
	"encoding/json"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/transfer"
)

// A check reads the HTML on the quiet app's own pasteboard.
func init() {
	merge("selection check", hostOps, map[string]func(string){"clip-html": func(string) {
		mygo.RunOnMain(func() {
			html, _ := mygo.Clipboard.ReadFormat(transfer.HTML)
			b, _ := json.Marshal(string(html))
			js("globalThis.__clipHtml=" + string(b))
		})
	}})
}
