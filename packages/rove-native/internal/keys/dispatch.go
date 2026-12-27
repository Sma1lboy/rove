package keys

import (
	"slices"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/state"
)

func commandFor(reg *feature.Registry, bindingID string, app *state.App) (feature.Command, bool) {
	if reg == nil {
		return feature.Command{}, false
	}
	for _, cmd := range reg.Commands() {
		matched := false
		for _, id := range cmd.Bindings {
			if id == bindingID {
				matched = true
				break
			}
		}
		if !matched {
			continue
		}
		if cmd.Live != nil && !cmd.Live(app) {
			continue
		}
		return cmd, true
	}
	return feature.Command{}, false
}

func runCommand(cmd feature.Command, app *state.App, chord string) bool {
	if cmd.RunChord != nil {
		cmd.RunChord(app, chord)
		return true
	}
	if cmd.Run != nil {
		cmd.Run(app)
		return true
	}
	return false
}

func appliesOn(row Row, prefix bool, surface Surface) bool {
	bound, ok := boundSurface(row, prefix)
	return ok && Command{Surface: bound}.AppliesOn(surface)
}

func boundSurface(row Row, prefix bool) (Surface, bool) {
	for _, spec := range commandSpecs {
		if spec.id == row.ID && spec.prefix == prefix && !spec.held {
			return spec.surface, true
		}
	}
	return scopeSurface(row.Scope), row.Scope != ScopeInbox
}

func match(app *state.App, reg *feature.Registry, surface Surface, prefix bool, candidates []string) (id, chord string, ok bool) {
	snap := For(app).Snapshot()
	if snap == nil {
		return "", "", false
	}
	for _, candidate := range candidates {
		best := 3
		for _, row := range snap.Rows {
			chords := row.Keys
			if prefix {
				chords = row.PrefixKeys
			}
			bound, bindable := boundSurface(row, prefix)
			cmd := Command{Surface: bound}
			if !bindable || !cmd.AppliesOn(surface) || cmd.Rank(surface) >= best || !slices.Contains(chords, candidate) {
				continue
			}
			if BindingLive(app, reg, row.ID) {
				best, id, chord, ok = cmd.Rank(surface), row.ID, candidate, true
			}
		}
		if ok {
			return id, chord, true
		}
	}
	return "", "", false
}

func matchDirect(app *state.App, reg *feature.Registry, surface Surface, candidates []string) (string, string, bool) {
	return match(app, reg, surface, false, candidates)
}

func matchPrefix(app *state.App, reg *feature.Registry, surface Surface, candidates []string) (string, string, bool) {
	return match(app, reg, surface, true, candidates)
}

func isPrefixStroke(snap *Snapshot, candidates []string) bool {
	for _, candidate := range candidates {
		for _, stroke := range snap.Prefix.FirstStrokes {
			if stroke == candidate {
				return true
			}
		}
	}
	return false
}

// RunBinding is a menu item or other outside trigger for a binding: what its first
// key would run here, else the command registered for it.
func RunBinding(app *state.App, reg *feature.Registry, bindingID string) bool {
	store := For(app)
	if store == nil {
		return false
	}
	row := store.Snapshot().ByID[bindingID]
	if len(row.Keys) > 0 {
		if id, chord, ok := matchDirect(app, reg, CurrentSurface(app, reg), row.Keys[:1]); ok {
			if cmd, found := commandFor(reg, id, app); found {
				return runCommand(cmd, app, chord)
			}
		}
	}
	if page := app.Page.Peek(); row.Scope == ScopeWorkspace && page != "" && page != reg.DefaultPage() {
		return false
	}
	if cmd, ok := commandFor(reg, bindingID, app); ok {
		return runCommand(cmd, app, "")
	}
	return false
}

func HandleKey(app *state.App, reg *feature.Registry, surface Surface, ev ui.KeyEvent) bool {
	store := For(app)
	if store == nil {
		return false
	}
	if ev.Key == ui.KeyUnknown {
		return false
	}
	if store.Composing() {
		return false
	}
	store.CancelHold()
	if app.PaletteOpen.Peek() || app.HelpOpen.Peek() {
		if ev.Key == ui.KeyEscape && ev.Mods == 0 {
			if app.PaletteOpen.Peek() {
				app.PaletteOpen.Set(false)
			} else {
				app.HelpOpen.Set(false)
			}
			store.Disarm()
			return true
		}
		return false
	}
	if reg != nil {
		page := app.Page.Peek()
		if page != "" && page != reg.DefaultPage() && page != "new-session" {
			surface = SurfaceNone
		} else {
			surface = CurrentSurface(app, reg)
		}
	}
	candidates := ChordCandidates(ev.Mods, ev.Key)
	if len(candidates) == 0 {
		armed := store.Armed()
		store.Disarm()
		return armed
	}
	textFocus := false
	if c := ui.Current(); c != nil {
		textFocus = c.FocusTakesText()
	}
	if !textFocus && modsLive(app) {
		if mod, ok := findMod(app, reg, candidates); ok {
			store.Disarm()
			fireMod(app, reg, mod)
			return true
		}
	}
	if store.Armed() {
		if ev.Key == ui.KeyEscape && ev.Mods == 0 {
			store.Disarm()
			return true
		}
		if id, chord, ok := matchPrefix(app, reg, surface, candidates); ok {
			runPrefix(app, reg, store, id, chord, StrokeText(candidates[0]))
			return true
		}
		if surface == SurfaceTerminal && isPrefixStroke(store.Snapshot(), candidates) {
			store.Disarm()
			return false
		}
		store.Disarm()
		return true
	}
	if isPrefixStroke(store.Snapshot(), candidates) {
		if surface == SurfaceTerminal || !textFocus {
			store.Arm()
			return true
		}
	}
	if textFocus {
		hasCmd := ev.Mods&ui.Super != 0
		if !hasCmd {
			return false
		}
	}
	if ev.Key == ui.KeyEscape {
		return false
	}
	if id, chord, ok := matchDirect(app, reg, surface, candidates); ok {
		return Run(app, reg, id, chord)
	}
	if reg == nil {
		return false
	}
	if page := app.Page.Peek(); page != "" && page != reg.DefaultPage() && page != "new-session" && !textFocus {
		if len(candidates) == 1 && candidates[0] == "q" {
			app.Page.Set("")
			return true
		}
		if ev.Mods == ui.Ctrl && ev.Key == ui.KeyC {
			app.Page.Set("")
			return true
		}
	}
	return false
}

func HandleModifierKey(app *state.App, ev ui.KeyEvent) bool {
	store := For(app)
	if store == nil || ev.Key != ui.KeyUnknown {
		return false
	}
	if ev.Mods == ui.Super {
		store.HoldDown()
	} else {
		store.ReleaseHold()
	}
	return false
}

func HandleModifierUp(app *state.App, ev ui.KeyEvent) bool {
	store := For(app)
	if store == nil {
		return false
	}
	if ev.Key == ui.KeyUnknown && ev.Mods&ui.Super == 0 {
		store.ReleaseHold()
	}
	return false
}

func HandleTerminalKey(app *state.App, reg *feature.Registry, mods ui.Modifiers, key ui.Key) bool {
	ev := ui.KeyEvent{Key: key, Mods: mods}
	store := For(app)
	if store == nil {
		return false
	}
	if ev.Key == ui.KeyUnknown {
		return false
	}
	if store.Composing() {
		return false
	}
	store.CancelHold()
	page := app.Page.Peek()
	surface := SurfaceTerminal
	if reg != nil {
		if page != "" && page != reg.DefaultPage() {
			return false
		}
	}
	candidates := ChordCandidates(ev.Mods, ev.Key)
	if len(candidates) == 0 {
		armed := store.Armed()
		store.Disarm()
		return armed
	}
	if reg != nil && modsLive(app) {
		if mod, ok := findMod(app, reg, candidates); ok {
			store.Disarm()
			fireMod(app, reg, mod)
			return true
		}
	}
	if store.Armed() {
		if ev.Key == ui.KeyEscape && ev.Mods == 0 {
			store.Disarm()
			return true
		}
		if id, chord, ok := matchPrefix(app, reg, surface, candidates); ok {
			runPrefix(app, reg, store, id, chord, StrokeText(candidates[0]))
			return true
		}
		if isPrefixStroke(store.Snapshot(), candidates) {
			store.Disarm()
			return false
		}
		store.Disarm()
		return true
	}
	if isPrefixStroke(store.Snapshot(), candidates) {
		store.Arm()
		return true
	}
	if id, chord, ok := matchDirect(app, reg, surface, candidates); ok {
		return Run(app, reg, id, chord)
	}
	if reg != nil && page != "" && page != reg.DefaultPage() && page != "new-session" {
		if ev.Key == ui.KeyEscape && ev.Mods == ui.Ctrl {
			app.Page.Set("")
			return true
		}
	}
	return false
}
