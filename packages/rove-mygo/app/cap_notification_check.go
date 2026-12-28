//go:build automation

package main

import "encoding/json"

var noticed []notice

func init() {
	showNotice = func(n notice) { noticed = append(noticed, n) }
	raiseWindow = func() {}
	merge("notification check", hostOps, map[string]func(string){"notice-check": func(do string) {
		if do == "click" {
			noticeClicked(noticed[len(noticed)-1].ID)
			return
		}
		b, _ := json.Marshal(noticed)
		jsCall("__notices", string(b))
	}})
}
