//go:build automation

package main

func init() {
	merge("visibility check", hostOps, map[string]func(string){"visibility-check": func(do string) {
		switch do {
		case "hide":
			win.Hide()
		case "show":
			win.ShowInactive()
		case "blur":
			sendFocus(false)
		case "focus":
			sendFocus(true)
		}
	}})
}
