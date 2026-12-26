package kit

import (
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

// Type is the type scale for app's UI font size.
func Type(app *state.App) theme.TypeScale {
	return theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
}
