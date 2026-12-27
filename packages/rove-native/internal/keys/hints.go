package keys

import (
	"rove-native/internal/i18n"
	"strings"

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

func HintText(app *state.App, id string) string {
	store := For(app)
	if store == nil {
		return ""
	}
	return store.ShortcutText(id)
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

func HintLines(app *state.App, ids []string) []struct{ Key, Label string } {
	store := For(app)
	if store == nil {
		return nil
	}
	out := make([]struct{ Key, Label string }, 0, len(ids))
	for _, id := range ids {
		row, ok := store.Row(id)
		if !ok {
			continue
		}
		text := store.ShortcutText(id)
		if text == "" {
			continue
		}
		label := row.DescZH
		if i18n.LocalePeek() == "en" {
			label = row.DescEN
		}
		out = append(out, struct{ Key, Label string }{Key: text, Label: label})
	}
	return out
}

func TrimControl(text string) string {
	return strings.TrimSpace(text)
}
