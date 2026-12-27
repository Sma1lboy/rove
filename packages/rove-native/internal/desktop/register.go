package desktop

import (
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/state"
)

var mounted int

func Register(r *feature.Registry) {
	r.AddComposerArea(feature.ComposerArea{
		ID: "desktop.snapshot",
		View: func(_ *state.App, h feature.ComposerHandle) {
			mounted++
			own := mounted
			snapshotTarget.composer = h
			ui.OnCleanup(func() {
				if own == mounted {
					snapshotTarget.composer = feature.ComposerHandle{}
				}
			})
		},
	})
}

func StartSnapshot(app *state.App, show func()) {
	snapshotTarget.app, snapshotTarget.show = app, show
	startSnapshotHelper()
}

func Stop() { stopSnapshotHelper() }
