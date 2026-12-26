package chat

import (
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func typeScale(app *state.App) theme.TypeScale {
	return theme.Type(func() float64 { return app.Prefs.Peek().UIFontSize })
}

func metaSize(app *state.App) func() float32 {
	return typeScale(app).Meta
}

func bodySize(app *state.App) func() float32 {
	return typeScale(app).Body
}

func displaySize(app *state.App) func() float32 {
	return typeScale(app).Display
}
