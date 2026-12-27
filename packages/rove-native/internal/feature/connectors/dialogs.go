package connectors

import "rove-native/internal/state"

func connectorDialogs(app *state.App, m *model) {
	inboxDialogs(app, m)
	chatHandDialog(app, m)
}
