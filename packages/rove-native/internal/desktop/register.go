package desktop

import (
	"rove-native/internal/feature"
	"rove-native/internal/state"
)

func Register(r *feature.Registry) {
	r.AddComposerArea(feature.ComposerArea{
		ID:   "desktop.snapshot",
		View: func(_ *state.App, h feature.ComposerHandle) { snapshotTarget.composer = h },
	})
}

func StartSnapshot(app *state.App, show func()) {
	snapshotTarget.app, snapshotTarget.show = app, show
	startSnapshotHelper()
}

func Stop() { stopSnapshotHelper() }
