package features

import (
	"rove-native/internal/feature"
	"rove-native/internal/feature/chat"
	"rove-native/internal/feature/sessions"
)

func New() *feature.Registry {
	r := &feature.Registry{}
	r.AddSidebar("sessions", sessions.View)
	r.AddMain(feature.MainView{ID: "chat", Match: chat.Match, View: chat.View})
	return r
}
