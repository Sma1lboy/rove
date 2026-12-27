package keys

import (
	"rove-native/internal/feature"
	"rove-native/internal/state"
)

func BindingLive(app *state.App, reg *feature.Registry, bindingID string) bool {
	if bindingID == "workspace.split.rename" && BindingLive(app, reg, "chat.tab.rename") {
		return false
	}
	_, ok := commandFor(reg, bindingID, app)
	return ok
}

func CurrentSurface(app *state.App, reg *feature.Registry) Surface {
	if reg == nil {
		return SurfaceNone
	}
	page := app.Page.Peek()
	if page != "" && page != reg.DefaultPage() {
		return SurfaceNone
	}
	store := For(app)
	if store == nil {
		return SurfaceWorkspace
	}
	return store.Surface()
}

func BadgeText(app *state.App, id string) string {
	store := For(app)
	if store == nil {
		return ""
	}
	snap := store.snap.Get()
	if snap == nil {
		return ""
	}
	if !store.armed.Get() {
		return ""
	}
	row, ok := snap.ByID[id]
	if !ok {
		return ""
	}
	if len(row.Keys) > 0 {
		return FormatChord(row.Keys[0])
	}
	if prefix := snap.PrefixKey(); prefix != "" && len(row.PrefixKeys) > 0 {
		return FormatChord(prefix) + " " + FormatChord(row.PrefixKeys[0])
	}
	return ""
}
