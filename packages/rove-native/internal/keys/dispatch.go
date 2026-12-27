package keys

import (
	"context"
	"log"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type focusEntry struct {
	sidebar   func()
	workspace func()
	files     func()
}

var (
	focusMu sync.Mutex
	focuses = map[*state.App]*focusEntry{}
)

func focusFor(app *state.App) *focusEntry {
	focusMu.Lock()
	defer focusMu.Unlock()
	entry := focuses[app]
	if entry == nil {
		entry = &focusEntry{}
		focuses[app] = entry
	}
	return entry
}

func SetFocusTarget(app *state.App, surface Surface, fn func()) {
	entry := focusFor(app)
	focusMu.Lock()
	defer focusMu.Unlock()
	switch surface {
	case SurfaceSidebar:
		entry.sidebar = fn
	case SurfaceWorkspace:
		entry.workspace = fn
	case SurfaceFiles:
		entry.files = fn
	}
}

func clearFocus(app *state.App) {
	focusMu.Lock()
	delete(focuses, app)
	focusMu.Unlock()
}

func FocusSurface(app *state.App, surface Surface) {
	entry := focusFor(app)
	focusMu.Lock()
	var fn func()
	switch surface {
	case SurfaceSidebar:
		fn = entry.sidebar
	case SurfaceWorkspace:
		fn = entry.workspace
	case SurfaceFiles:
		fn = entry.files
	}
	focusMu.Unlock()
	if store := For(app); store != nil {
		store.SetSurface(surface)
	}
	if fn != nil {
		fn()
	}
}

type FocusDirection int

const (
	FocusNext FocusDirection = 1
	FocusPrev FocusDirection = -1
)

func FocusPane(app *state.App, reg *feature.Registry, dir FocusDirection) {
	entry := focusFor(app)
	focusMu.Lock()
	order := make([]func(), 0, 3)
	hasFiles := false
	if reg != nil {
		if _, ok := reg.Panel(app.RightPanel.Peek()); ok {
			hasFiles = entry.files != nil
		}
	}
	if entry.sidebar != nil {
		order = append(order, entry.sidebar)
	}
	if entry.workspace != nil {
		order = append(order, entry.workspace)
	}
	if hasFiles {
		order = append(order, entry.files)
	}
	focusMu.Unlock()
	if len(order) == 0 {
		return
	}
	surface := For(app).Surface()
	current := 0
	switch surface {
	case SurfaceSidebar:
		current = 0
	case SurfaceWorkspace:
		if entry.sidebar != nil && entry.workspace != nil {
			current = 1
		}
	case SurfaceFiles:
		if hasFiles {
			current = len(order) - 1
		}
	}
	next := current + int(dir)
	if next < 0 {
		next = 0
	}
	if next >= len(order) {
		next = len(order) - 1
	}
	target := order[next]
	switch {
	case next == 0 && entry.sidebar != nil:
		For(app).SetSurface(SurfaceSidebar)
	case hasFiles && next == len(order)-1:
		For(app).SetSurface(SurfaceFiles)
	default:
		For(app).SetSurface(SurfaceWorkspace)
	}
	target()
}

type trackedSurface struct {
	surface Surface
	el      ui.Element
}

var (
	trackMu sync.Mutex
	tracked = map[*state.App][]*trackedSurface{}
)

func TrackSurface(app *state.App, surface Surface, el ui.Element) {
	own := &trackedSurface{surface: surface, el: el}
	trackMu.Lock()
	tracked[app] = append(tracked[app], own)
	trackMu.Unlock()
	ui.OnCleanup(func() {
		trackMu.Lock()
		defer trackMu.Unlock()
		tracked[app] = slices.DeleteFunc(tracked[app], func(e *trackedSurface) bool { return e == own })
		if len(tracked[app]) == 0 {
			delete(tracked, app)
		}
	})
	ui.Watch(func() Surface {
		trackMu.Lock()
		entries := slices.Clone(tracked[app])
		trackMu.Unlock()
		best := SurfaceNone
		bestRank := -1
		for _, e := range entries {
			if !e.el.FocusWithin() {
				continue
			}
			rank := 0
			switch e.surface {
			case SurfaceWorkspace:
				rank = 1
			case SurfaceSidebar:
				rank = 2
			case SurfaceFiles:
				rank = 3
			case SurfaceTerminal:
				rank = 4
			}
			if rank > bestRank {
				bestRank = rank
				best = e.surface
			}
		}
		if best == SurfaceNone {
			best = SurfaceWorkspace
		}
		return best
	}, func(best, _ Surface) {
		if store := For(app); store != nil {
			store.SetSurface(best)
		}
	})
}

var (
	modPaneMu sync.Mutex
	modPaneFn func(app *state.App, reg *feature.Registry, taskID, pane string)
)

func SetModPaneHandler(fn func(app *state.App, reg *feature.Registry, taskID, pane string)) {
	modPaneMu.Lock()
	modPaneFn = fn
	modPaneMu.Unlock()
}

func fireMod(app *state.App, reg *feature.Registry, mod ModChord) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		if mod.Kind == "action" {
			if err := app.Client.Request(ctx, "plugin.chordAction", map[string]any{"chord": mod.Chord}, nil); err != nil {
				log.Printf("[rove-native] plugin.chordAction %s: %v", mod.Chord, err)
			}
			return
		}
		taskID := app.Selected.Peek()
		if taskID == "" {
			return
		}
		var reply struct {
			TabID string `json:"tabId"`
		}
		args := map[string]any{"taskId": taskID, "pane": mod.Target}
		modPaneMu.Lock()
		handler := modPaneFn
		modPaneMu.Unlock()
		if handler != nil {
			handler(app, reg, taskID, mod.Target)
			return
		}
		if err := app.Client.Request(ctx, "plugin.paneOpen", args, &reply); err != nil {
			log.Printf("[rove-native] plugin.paneOpen %s: %v", mod.Target, err)
			return
		}
		app.Post(func() { app.Select(taskID) })
	}()
}

func appliesOn(row Row, surface Surface, page string) bool {
	if row.Scope == ScopeGlobal {
		return true
	}
	if surface == SurfaceNone {
		return false
	}
	if row.Scope == ScopeSidebar {
		return surface == SurfaceSidebar
	}
	if row.Scope == ScopeWorkspace {
		return surface == SurfaceWorkspace || surface == SurfaceTerminal
	}
	if row.Scope == ScopeFiles {
		return surface == SurfaceFiles
	}
	if row.Scope == ScopeTerminal {
		return surface == SurfaceTerminal
	}
	return false
}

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

func sortedRowsForSurface(snap *Snapshot, surface Surface, page string) []Row {
	out := make([]Row, 0, len(snap.Rows))
	for _, row := range snap.Rows {
		if appliesOn(row, surface, page) {
			out = append(out, row)
		}
	}
	return out
}

func rowSpecificity(row Row, surface Surface, page string) int {
	if row.Scope == ScopeGlobal {
		return 2
	}
	if row.Scope == ScopeWorkspace && surface == SurfaceTerminal {
		return 1
	}
	if (row.Scope == ScopeFiles && surface == SurfaceFiles) ||
		(row.Scope == ScopeSidebar && surface == SurfaceSidebar) ||
		(row.Scope == ScopeWorkspace && surface == SurfaceWorkspace) ||
		(row.Scope == ScopeTerminal && surface == SurfaceTerminal) {
		return 0
	}
	return 1
}

func effectiveSurface(app *state.App, reg *feature.Registry) Surface {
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

func matchDirect(app *state.App, reg *feature.Registry, surface Surface, page string, candidates []string) (string, string, bool) {
	snap := For(app).Snapshot()
	if snap == nil {
		return "", "", false
	}
	bestScore := 99
	var bestRow Row
	var bestChord string
	for _, row := range snap.Rows {
		if !appliesOn(row, surface, page) {
			continue
		}
		for _, chord := range row.Keys {
			for _, candidate := range candidates {
				if chord != candidate {
					continue
				}
				score := rowSpecificity(row, surface, page)
				if score < bestScore {
					if cmd, ok := commandFor(reg, row.ID, app); ok {
						_ = cmd
						bestScore = score
						bestRow = row
						bestChord = candidate
					}
				}
			}
		}
	}
	if bestScore > 2 {
		return "", "", false
	}
	return bestRow.ID, bestChord, true
}

func matchPrefix(app *state.App, reg *feature.Registry, surface Surface, page string, candidates []string) (string, string, bool) {
	snap := For(app).Snapshot()
	if snap == nil {
		return "", "", false
	}
	bestScore := 99
	var bestRow Row
	var bestChord string
	for _, row := range snap.Rows {
		if !appliesOn(row, surface, page) {
			continue
		}
		for _, chord := range row.PrefixKeys {
			for _, candidate := range candidates {
				if chord != candidate {
					continue
				}
				score := rowSpecificity(row, surface, page)
				if score < bestScore {
					if _, ok := commandFor(reg, row.ID, app); ok {
						bestScore = score
						bestRow = row
						bestChord = candidate
					}
				}
			}
		}
	}
	if bestScore > 2 {
		return "", "", false
	}
	return bestRow.ID, bestChord, true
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

func findMod(app *state.App, reg *feature.Registry, candidates []string) (ModChord, bool) {
	snap := For(app).Snapshot()
	if snap == nil || len(snap.Mods) == 0 {
		return ModChord{}, false
	}
	page := app.Page.Peek()
	if page == "worktrees" || page == "update" {
		return ModChord{}, false
	}
	for _, mod := range snap.Mods {
		for _, candidate := range candidates {
			if mod.Chord == candidate {
				return mod, true
			}
		}
	}
	return ModChord{}, false
}

func modsLive(app *state.App) bool {
	if app.PaletteOpen.Peek() || app.HelpOpen.Peek() {
		return false
	}
	page := app.Page.Peek()
	return page != "worktrees" && page != "update"
}

func RunBinding(app *state.App, reg *feature.Registry, bindingID string) bool {
	store := For(app)
	if store == nil {
		return false
	}
	surface := effectiveSurface(app, reg)
	page := app.Page.Peek()
	offChat := page != "" && page != reg.DefaultPage()
	if offChat {
		page = ""
	}
	row := store.Snapshot().ByID[bindingID]
	if len(row.Keys) > 0 {
		if id, chord, ok := matchDirect(app, reg, surface, page, row.Keys[:1]); ok {
			if cmd, found := commandFor(reg, id, app); found {
				return runCommand(cmd, app, chord)
			}
		}
	}
	if offChat && row.Scope == ScopeWorkspace {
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
			surface = effectiveSurface(app, reg)
		}
	}
	if surface == SurfaceNone && store.Armed() {
		if ev.Key == ui.KeyEscape && ev.Mods == 0 {
			store.Disarm()
			return true
		}
		return false
	}
	candidates := ChordCandidates(ev.Mods, ev.Key)
	if len(candidates) == 0 {
		return false
	}
	textFocus := false
	if c := ui.Current(); c != nil {
		textFocus = c.FocusTakesText()
	}
	page := ""
	if reg != nil {
		page = app.Page.Peek()
		if page != "" && page != reg.DefaultPage() {
			page = ""
		}
	}
	if !textFocus && modsLive(app) {
		if mod, ok := findMod(app, reg, candidates); ok {
			store.Disarm()
			fireMod(app, reg, mod)
			return true
		}
	}
	if store.Armed() {
		if id, chord, ok := matchPrefix(app, reg, surface, page, candidates); ok {
			store.Disarm()
			if cmd, found := commandFor(reg, id, app); found {
				runCommand(cmd, app, chord)
			}
			return true
		}
		if surface == SurfaceTerminal && isPrefixStroke(store.Snapshot(), candidates) {
			store.Disarm()
			return false
		}
		store.Disarm()
		if ev.Key == ui.KeyEscape && ev.Mods == 0 {
			return true
		}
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
		if store.Armed() {
			store.Disarm()
			return true
		}
		return false
	}
	if id, chord, ok := matchDirect(app, reg, surface, page, candidates); ok {
		if cmd, found := commandFor(reg, id, app); found {
			return runCommand(cmd, app, chord)
		}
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
	if ev.Mods&ui.Super != 0 {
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
		return false
	}
	if reg != nil && modsLive(app) {
		if mod, ok := findMod(app, reg, candidates); ok {
			store.Disarm()
			fireMod(app, reg, mod)
			return true
		}
	}
	if store.Armed() {
		if id, chord, ok := matchPrefix(app, reg, surface, page, candidates); ok {
			store.Disarm()
			if cmd, found := commandFor(reg, id, app); found {
				runCommand(cmd, app, chord)
			}
			return true
		}
		if isPrefixStroke(store.Snapshot(), candidates) {
			store.Disarm()
			return false
		}
		store.Disarm()
		if ev.Key == ui.KeyEscape && ev.Mods == 0 {
			return true
		}
		return true
	}
	if isPrefixStroke(store.Snapshot(), candidates) {
		store.Arm()
		return true
	}
	snap := store.Snapshot()
	if snap != nil {
		bestScore := 99
		var bestRow Row
		var bestChord string
		for _, row := range snap.Rows {
			if !appliesOn(row, surface, page) {
				continue
			}
			for _, chord := range row.Keys {
				for _, candidate := range candidates {
					if chord != candidate {
						continue
					}
					score := rowSpecificity(row, surface, page)
					if score < bestScore {
						if _, ok := commandFor(reg, row.ID, app); ok {
							bestScore = score
							bestRow = row
							bestChord = candidate
						}
					}
				}
			}
		}
		if bestScore <= 2 {
			if cmd, found := commandFor(reg, bestRow.ID, app); found {
				return runCommand(cmd, app, bestChord)
			}
		}
	}
	if reg != nil && page != "" && page != reg.DefaultPage() && page != "new-session" {
		if ev.Key == ui.KeyEscape && ev.Mods == ui.Ctrl {
			app.Page.Set("")
			return true
		}
	}
	return false
}

func BindingLive(app *state.App, reg *feature.Registry, bindingID string) bool {
	if reg == nil {
		return false
	}
	for _, cmd := range reg.Commands() {
		for _, id := range cmd.Bindings {
			if id == bindingID {
				if cmd.Live != nil && !cmd.Live(app) {
					continue
				}
				return true
			}
		}
	}
	return false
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

func AvailableRows(app *state.App, reg *feature.Registry, prefix bool) []Row {
	store := For(app)
	if store == nil {
		return nil
	}
	snap := store.Snapshot()
	surface := CurrentSurface(app, reg)
	page := ""
	if reg != nil {
		page = app.Page.Peek()
		if page != "" && page != reg.DefaultPage() {
			page = ""
		}
	}
	out := make([]Row, 0, len(snap.Rows))
	for _, row := range snap.Rows {
		if !appliesOn(row, surface, page) {
			continue
		}
		if prefix {
			if len(row.PrefixKeys) == 0 {
				continue
			}
		} else if len(row.Keys) == 0 {
			continue
		}
		if !BindingLive(app, reg, row.ID) {
			continue
		}
		out = append(out, row)
	}
	return out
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
	armed := store.armed.Get()
	held := store.held.Get()
	if !armed && !held {
		return ""
	}
	row, ok := snap.ByID[id]
	if !ok {
		return ""
	}
	if armed && len(row.PrefixKeys) > 0 && len(snap.Prefix.FirstStrokes) > 0 {
		return FormatPrefixChord(snap.Prefix.FirstStrokes[0], row.PrefixKeys[0])
	}
	if len(row.Keys) > 0 {
		return FormatChord(row.Keys[0])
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

func ParseUIChord(chord string) (ui.Modifiers, ui.Key, bool) {
	parts := strings.Split(chord, "+")
	if len(parts) == 0 {
		return 0, 0, false
	}
	keyName := parts[len(parts)-1]
	var mods ui.Modifiers
	for _, part := range parts[:len(parts)-1] {
		switch part {
		case "ctrl":
			mods |= ui.Ctrl
		case "cmd":
			mods |= ui.Super
		case "alt":
			mods |= ui.Alt
		case "shift":
			mods |= ui.Shift
		default:
			return 0, 0, false
		}
	}
	named := map[string]ui.Key{
		"enter": ui.KeyEnter, "escape": ui.KeyEscape, "backspace": ui.KeyBackspace, "tab": ui.KeyTab,
		"space": ui.KeySpace, "delete": ui.KeyDelete, "insert": ui.KeyInsert, "home": ui.KeyHome,
		"end": ui.KeyEnd, "pageup": ui.KeyPageUp, "pagedown": ui.KeyPageDown,
		"left": ui.KeyLeft, "right": ui.KeyRight, "up": ui.KeyUp, "down": ui.KeyDown,
		"f1": ui.KeyF1, "f2": ui.KeyF2, "f3": ui.KeyF3, "f4": ui.KeyF4, "f5": ui.KeyF5, "f6": ui.KeyF6,
		"f7": ui.KeyF7, "f8": ui.KeyF8, "f9": ui.KeyF9, "f10": ui.KeyF10, "f11": ui.KeyF11, "f12": ui.KeyF12,
		"-": ui.KeyMinus, "=": ui.KeyEqual, ",": ui.KeyComma, ".": ui.KeyPeriod, "/": ui.KeySlash,
		";": ui.KeySemicolon, "'": ui.KeyQuote, "[": ui.KeyBracketLeft, "]": ui.KeyBracketRight,
		"\\": ui.KeyBackslash, "`": ui.KeyBackquote,
	}
	if key, ok := named[keyName]; ok {
		return mods, key, true
	}
	if len([]rune(keyName)) == 1 {
		r := []rune(keyName)[0]
		switch {
		case r >= 'a' && r <= 'z':
			return mods, ui.KeyA + ui.Key(r-'a'), true
		case r >= '0' && r <= '9':
			return mods, ui.Key0 + ui.Key(r-'0'), true
		}
	}
	return 0, 0, false
}

func RegisterGlobalShortcuts(app *state.App, reg *feature.Registry, store *Store, surface Surface, page string) {
	snap := store.Snapshot()
	if snap == nil {
		return
	}
	for _, row := range snap.Rows {
		if len(row.Keys) == 0 || !appliesOn(row, surface, page) {
			continue
		}
		row := row
		for _, chord := range row.Keys {
			mods, key, ok := ParseUIChord(chord)
			if !ok {
				continue
			}
			if key == ui.KeyEnter || key == ui.KeyEscape || key == ui.KeyTab || key == ui.KeySpace {
				if mods == 0 {
					continue
				}
			}
			chord := chord
			ui.Shortcut(mods, key, func() {
				if store.Composing() || app.PaletteOpen.Peek() || app.HelpOpen.Peek() {
					return
				}
				if cmd, ok := commandFor(reg, row.ID, app); ok {
					runCommand(cmd, app, chord)
				}
			})
		}
	}
}
