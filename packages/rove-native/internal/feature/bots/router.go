package bots

import (
	"fmt"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func Register(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID:    "bots",
		Title: func() string { return i18n.Peek("bots.pageTitle") },
		Icon:  "robot",
		View:  View,
	})
	r.AddPanel(feature.Panel{
		ID:    "bot",
		Title: func() string { return i18n.Peek("bots.group") },
		Icon:  "mood-smile",
		View:  botPanelView,
	})
}

func View(app *state.App, _ *feature.Registry) {
	m := modelFor(app)
	if c := ui.Current(); c != nil {
		m.ctx = c
		app.Attach(c)
	}
	if !m.Loaded.Peek() {
		go m.refresh()
	}
	go m.ensureEngines()
	ui.DynamicOn(func() string {
		look := fmt.Sprint(app.Palette.Get().Paper, i18n.Current())
		if id := m.GroupID.Get(); id != "" {
			return look + "group:" + id
		}
		if id := newConvTarget(m); id != "" {
			return look + "new:" + id
		}
		return look
	}, func(string) {
		switch {
		case m.GroupID.Peek() != "":
			ui.Shortcut(0, ui.KeyEscape, m.CloseGroup)
			groupChatView(app, m, m.GroupID.Peek())
		case m.NewConvOpen.Peek():
			ui.Shortcut(0, ui.KeyEscape, func() {
				m.NewConvOpen.Set(false)
				app.Page.Set("")
			})
			newConversationView(app, m, m.Selected.Peek())
		default:
			directoryView(app, m)
		}
	})
}
