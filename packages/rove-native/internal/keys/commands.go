package keys

import (
	"strings"

	"rove-native/internal/feature"
	"rove-native/internal/state"
)

type commandSpec struct {
	id      string
	prefix  bool
	surface Surface
	held    bool
}

var commandSpecs = []commandSpec{
	{id: "terminal.scroll-up", surface: SurfaceTerminal},
	{id: "terminal.scroll-down", surface: SurfaceTerminal},
	{id: "terminal.reset", surface: SurfaceTerminal},
	{id: "palette.open"},
	{id: "help.open"},
	{id: "focus.next"},
	{id: "chat.tab.new"},
	{id: "chat.tab.rename", surface: SurfaceWorkspace},
	{id: "chat.tab.cycle-next", surface: SurfaceWorkspace},
	{id: "chat.tab.cycle-prev", surface: SurfaceWorkspace},
	{id: "chat.tab.goto", surface: SurfaceWorkspace},
	{id: "attention.next"},
	{id: "sidebar.search.enter", held: true},
	{id: "app.refresh", prefix: true},
	{id: "palette.open", prefix: true},
	{id: "task.new.global", prefix: true},
	{id: "chat.tab.fork", prefix: true},
	{id: "chat.fork.new", prefix: true},
	{id: "settings.open", prefix: true},
	{id: "inbox.show", prefix: true},
	{id: "focus.previous", prefix: true},
	{id: "focus.next", prefix: true},
	{id: "workspace.filesToggle", prefix: true},
	{id: "files.quickOpen", prefix: true},
	{id: "files.searchText", prefix: true},
	{id: "files.createPR", prefix: true},
	{id: "chat.tab.close", prefix: true},
	{id: "kanban.open", prefix: true},
	{id: "automations.open", prefix: true},
	{id: "workItems.open", prefix: true},
	{id: "task.moveMode", prefix: true},
	{id: "files.syncBase", prefix: true},
	{id: "files.fixChecks", prefix: true},
	{id: "task.openEditor", prefix: true},
	{id: "workspace.split.right", surface: SurfaceWorkspace},
	{id: "workspace.split.down", surface: SurfaceWorkspace},
	{id: "workspace.split.focus-next", surface: SurfaceWorkspace},
	{id: "workspace.split.close", prefix: true, surface: SurfaceWorkspace},
	{id: "workspace.split.rename", surface: SurfaceWorkspace},
}

type Command struct {
	Row
	Chords  []string
	Prefix  bool
	Surface Surface
}

func (c Command) Rank(surface Surface) int {
	switch c.Surface {
	case surface:
		if surface != SurfaceNone {
			return 0
		}
	case SurfaceNone:
	default:
		return 1
	}
	return 2
}

func (c Command) AppliesOn(surface Surface) bool {
	return c.Surface == SurfaceNone || c.Surface == surface || surface == SurfaceTerminal && c.Surface == SurfaceWorkspace
}

func scopeSurface(scope Scope) Surface {
	switch scope {
	case ScopeSidebar, ScopeWorkspace, ScopeFiles, ScopeTerminal:
		return Surface(scope)
	}
	return SurfaceNone
}

func modified(chords []string) []string {
	out := make([]string, 0, len(chords))
	for _, chord := range chords {
		if strings.HasPrefix(chord, "ctrl+") || strings.HasPrefix(chord, "cmd+") || strings.HasPrefix(chord, "alt+") {
			out = append(out, chord)
		}
	}
	return out
}

func AllCommands(snap *Snapshot) []Command {
	if snap == nil {
		return nil
	}
	out := make([]Command, 0, len(commandSpecs)*2)
	direct := map[string]bool{}
	for _, spec := range commandSpecs {
		row, ok := snap.ByID[spec.id]
		if !ok {
			continue
		}
		cmd := Command{Row: row, Chords: row.Keys, Prefix: spec.prefix, Surface: spec.surface}
		switch {
		case spec.prefix:
			cmd.Chords = row.PrefixKeys
		case spec.held:
			cmd.Chords = modified(row.Keys)
		}
		if !spec.prefix {
			direct[spec.id] = true
		}
		out = append(out, cmd)
	}
	for _, spec := range commandSpecs {
		row, ok := snap.ByID[spec.id]
		if !ok || !spec.prefix || len(row.Keys) == 0 || direct[spec.id] {
			continue
		}
		direct[spec.id] = true
		out = append(out, Command{Row: row, Chords: row.Keys, Surface: scopeSurface(row.Scope)})
	}
	return out
}

func Exists(reg *feature.Registry, id string) bool {
	if reg == nil {
		return false
	}
	for _, cmd := range reg.Commands() {
		for _, bound := range cmd.Bindings {
			if bound == id {
				return true
			}
		}
	}
	return false
}

func LiveCommands(app *state.App, reg *feature.Registry, surface Surface) []Command {
	store := For(app)
	if store == nil {
		return nil
	}
	all := AllCommands(store.Snapshot())
	out := make([]Command, 0, len(all))
	for _, cmd := range all {
		if cmd.AppliesOn(surface) && BindingLive(app, reg, cmd.ID) {
			out = append(out, cmd)
		}
	}
	return out
}

func Reach(app *state.App, reg *feature.Registry, surface Surface) (direct, prefix map[string]bool) {
	direct, prefix = map[string]bool{}, map[string]bool{}
	for _, cmd := range LiveCommands(app, reg, surface) {
		if cmd.Prefix {
			prefix[cmd.ID] = true
		} else {
			direct[cmd.ID] = true
		}
	}
	return direct, prefix
}

func (s *Snapshot) PrefixKey() string {
	if s == nil || len(s.Prefix.FirstStrokes) == 0 {
		return ""
	}
	return s.Prefix.FirstStrokes[0]
}

func StrokeText(chord string) string {
	if rest, ok := strings.CutPrefix(chord, "shift+"); ok && len([]rune(rest)) == 1 {
		return strings.ToUpper(rest)
	}
	return chord
}

func Run(app *state.App, reg *feature.Registry, id, chord string) bool {
	cmd, ok := commandFor(reg, id, app)
	return ok && runCommand(cmd, app, chord)
}

func runPrefix(app *state.App, reg *feature.Registry, store *Store, id, chord, label string) {
	store.Disarm()
	store.pushEntry(label, id)
	Run(app, reg, id, chord)
}

func RunPrefixStroke(app *state.App, reg *feature.Registry, stroke string) {
	store := For(app)
	if store == nil {
		return
	}
	if id, chord, ok := matchPrefix(app, reg, CurrentSurface(app, reg), []string{stroke}); ok {
		runPrefix(app, reg, store, id, chord, StrokeText(stroke))
		return
	}
	store.Disarm()
}
