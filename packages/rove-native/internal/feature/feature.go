package feature

import "rove-native/internal/state"

type View func(app *state.App)

type SidebarSlot struct {
	ID   string
	View View
}

type MainView struct {
	ID    string
	Match func(app *state.App) bool
	View  View
}

type Registry struct {
	sidebar []SidebarSlot
	main    []MainView
}

func (r *Registry) AddSidebar(id string, view View) {
	r.sidebar = append(r.sidebar, SidebarSlot{ID: id, View: view})
}

func (r *Registry) Sidebar() []SidebarSlot {
	return r.sidebar
}

func (r *Registry) AddMain(v MainView) {
	r.main = append(r.main, v)
}

func (r *Registry) Main() []MainView {
	return r.main
}

func (r *Registry) ActiveMain(app *state.App) string {
	for _, m := range r.main {
		if m.Match(app) {
			return m.ID
		}
	}
	return ""
}
