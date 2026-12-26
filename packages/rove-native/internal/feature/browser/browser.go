package browser

import (
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func Register(r *feature.Registry) {
	r.AddPanel(feature.Panel{
		ID:    "browser",
		Title: func() string { return i18n.T("browser.panelTitle") },
		Icon:  "world",
		View:  viewBrowser,
	})
	r.AddCommand(feature.Command{
		ID:       "panel.browser",
		Title:    func() string { return i18n.T("browser.cmdBrowser") },
		Keywords: "browser web panel",
		Run: func(app *state.App) {
			if app.RightPanel.Peek() == "browser" {
				app.RightPanel.Set("")
			} else {
				app.RightPanel.Set("browser")
			}
		},
	})
}
