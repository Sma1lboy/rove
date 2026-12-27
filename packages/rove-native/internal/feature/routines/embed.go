package routines

import (
	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

// NewForTask opens the new-routine dialog with its runs bound to one chat tab.
// The caller mounts it with Composer.
func NewForTask(app *state.App, repo, taskID, tabID string) {
	m := modelFor(app)
	m.openCreate("new/"+taskID, func() {
		m.repoTouched = true
		m.FormRepo.Set(repo)
		m.FormTargetTask.Set(taskID)
		m.FormTargetTab.Set(tabID)
	})
	m.FetchEngines()
}

// Composer mounts the routine dialog outside the routines page and reports each close.
func Composer(app *state.App, closed func()) {
	m := modelFor(app)
	if c := ui.Current(); c != nil {
		m.ctx = c
	}
	ui.Watch(m.ComposerOpen.Get, func(open, was bool) {
		if was && !open {
			closed()
		}
	})
	composerDialog(app, m)
}

// Focus selects a routine before the routines page is shown.
func Focus(app *state.App, id string) { modelFor(app).Selected.Set(id) }
