package chat

import (
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func metaSize(app *state.App) func() float32 {
	return kit.Type(app).Meta
}

func bodySize(app *state.App) func() float32 {
	return kit.Type(app).Body
}

func displaySize(app *state.App) func() float32 {
	return kit.Type(app).Display
}
