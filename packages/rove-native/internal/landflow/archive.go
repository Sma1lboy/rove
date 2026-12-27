package landflow

import (
	"rove-native/internal/archiveflow"
	"rove-native/internal/state"
)

func (m *dialogModel) archive(app *state.App, taskID string) { archiveflow.Open(app, taskID) }
