package shell

import (
	"cmp"
	"slices"
	"strings"

	"rove-native/internal/feature"
	"rove-native/internal/keys"
	"rove-native/internal/state"
)

type paletteRow struct {
	cmd          feature.Command
	title        string
	shortcut     string
	rank         int
	prefix       bool
	order        int
	searchChords []string
}

func commandShortcut(app *state.App, cmd feature.Command) string {
	store := keys.For(app)
	if store == nil || len(cmd.Bindings) == 0 {
		if !cmd.Shortcut.IsZero() {
			return shortcutLabel(cmd.Shortcut)
		}
		return ""
	}
	for _, id := range cmd.Bindings {
		row, ok := store.Row(id)
		if !ok {
			continue
		}
		if len(row.Keys) > 0 {
			return keys.FormatChord(row.Keys[0])
		}
		if len(row.PrefixKeys) > 0 && len(store.Snapshot().Prefix.FirstStrokes) > 0 {
			return keys.FormatPrefixChord(store.Snapshot().Prefix.FirstStrokes[0], row.PrefixKeys[0])
		}
	}
	return ""
}

func commandScope(reg *feature.Registry, cmd feature.Command) string {
	_ = reg
	switch cmd.ID {
	case "shell.help", "shell.focus-next", "shell.focus-previous", "shell.attention-next",
		"shell.settings", "shell.inbox", "shell.routines", "shell.update",
		"shell.kanban", "shell.issues", "newsession.open", "newsession.newGlobal", "panel.files":
		return "global"
	}
	for _, id := range cmd.Bindings {
		for _, binding := range keys.DefaultBindings {
			if binding.ID == id {
				return string(binding.Scope)
			}
		}
	}
	return ""
}

var paletteHidden = map[string]bool{
	"shell.command-palette": true,
	"shell.toggle-sidebar":  true,
	"shell.update":          true,
	"session.next":          true,
	"workspace.newEngine":   true,
	"workspace.newShell":    true,
	"workspace.find":        true,
	"workspace.chat":        true,
	"panel.changes":         true,
	"panel.browser":         true,
}

var paletteOrder = []string{
	"shell.help",
	"shell.focus-next",
	"newsession.open",
	"workspace.tabRename",
	"workspace.tabNext",
	"workspace.tabPrev",
	"workspace.tabGoto",
	"shell.attention-next",
	"workspace.splitRight",
	"workspace.splitDown",
	"workspace.paneNext",
	"workspace.paneClose",
	"workspace.reset",
	"newsession.newGlobal",
	"shell.settings",
	"shell.inbox",
	"shell.focus-previous",
	"panel.files",
	"workspace.tabClose",
	"shell.kanban",
	"shell.routines",
	"shell.issues",
	"shell.update",
}

func paletteIndex(id string) int {
	for i, oid := range paletteOrder {
		if oid == id {
			return i
		}
	}
	return len(paletteOrder) + 100
}

func paletteRows(app *state.App, reg *feature.Registry) []paletteRow {
	cmds := reg.Commands()
	surface := app.PaletteSurface.Peek()
	if surface == "" {
		surface = string(keys.CurrentSurface(app, reg))
	}
	out := make([]paletteRow, 0, len(cmds))
	store := keys.For(app)
	for i, cmd := range cmds {
		if paletteHidden[cmd.ID] {
			continue
		}
		if cmd.ID == "session.previous" && len(cmd.Bindings) > 0 {
			continue
		}
		if cmd.Live != nil && !cmd.Live(app) {
			continue
		}
		shortcut := commandShortcut(app, cmd)
		if shortcut == "" && len(cmd.Bindings) > 0 {
			continue
		}
		scope := commandScope(reg, cmd)
		if scope != "" && scope != "global" && scope != surface && !(surface == "terminal" && scope == "workspace") {
			continue
		}
		title := cmd.ID
		if cmd.Title != nil {
			title = cmd.Title()
		}
		rank := 2
		if scope != "" && scope == surface {
			rank = 0
		} else if scope != "" && scope != "global" {
			rank = 1
		}
		prefix := false
		var chords []string
		if store != nil {
			for j, id := range cmd.Bindings {
				if row, ok := store.Row(id); ok {
					if j == 0 && len(row.Keys) == 0 && len(row.PrefixKeys) > 0 {
						prefix = true
					}
					for _, chord := range row.Keys {
						chords = append(chords, chord, keys.FormatChord(chord))
					}
					for _, chord := range row.PrefixKeys {
						chords = append(chords, chord)
					}
				}
			}
		}
		order := paletteIndex(cmd.ID)*1000 + i
		out = append(out, paletteRow{cmd: cmd, title: title, shortcut: shortcut, rank: rank, prefix: prefix, order: order, searchChords: chords})
	}
	slices.SortStableFunc(out, func(a, b paletteRow) int {
		if c := cmp.Compare(a.rank, b.rank); c != 0 {
			return c
		}
		if a.prefix != b.prefix {
			if a.prefix {
				return 1
			}
			return -1
		}
		return cmp.Compare(a.order, b.order)
	})
	return out
}

func wordBoundary(text string, at int) bool {
	if at <= 0 {
		return true
	}
	switch text[at-1] {
	case ' ', '/', '-', '_', ':', '.':
		return true
	}
	return false
}

func scoreText(text, term string) (int, bool) {
	if term == "" {
		return 0, true
	}
	t := strings.ToLower(text)
	if t == term {
		return 1000, true
	}
	if strings.HasPrefix(t, term) {
		return 800 - min(len(t)-len(term), 100), true
	}
	if at := strings.Index(t, term); at >= 0 {
		if wordBoundary(t, at) {
			return 650 - min(at, 100), true
		}
		return 450 - min(at, 100), true
	}
	query := []rune(term)
	j := 0
	for _, r := range t {
		if r == query[j] {
			j++
			if j == len(query) {
				return 100, true
			}
		}
	}
	return 0, false
}

func commandScore(row paletteRow, query string) int {
	terms := strings.Fields(strings.ToLower(query))
	if len(terms) == 0 {
		return 0
	}
	total := 0
	for _, term := range terms {
		best := -1
		try := func(text string) {
			if text == "" {
				return
			}
			if sc, ok := scoreText(text, term); ok {
				if sc > best {
					best = sc
				}
			}
		}
		try(row.title)
		try(row.cmd.Keywords)
		try(row.shortcut)
		for _, chord := range row.searchChords {
			try(chord)
		}
		if best < 0 {
			return -1
		}
		total += best
	}
	return total
}

func matchCommandRows(app *state.App, reg *feature.Registry, query string) (rows []paletteRow, best int) {
	items := paletteRows(app, reg)
	if strings.TrimSpace(query) == "" {
		return items, 0
	}
	type scored struct {
		row   paletteRow
		score int
		at    int
	}
	hits := make([]scored, 0, len(items))
	for i, it := range items {
		sc := commandScore(it, query)
		if sc < 0 {
			continue
		}
		hits = append(hits, scored{row: it, score: sc, at: i})
	}
	slices.SortStableFunc(hits, func(a, b scored) int {
		if c := cmp.Compare(b.score, a.score); c != 0 {
			return c
		}
		return a.at - b.at
	})
	for _, h := range hits {
		rows = append(rows, h.row)
	}
	if len(hits) > 0 {
		best = hits[0].score
	}
	return rows, best
}

func paletteScore(query, text string) int {
	sc, ok := scoreText(text, strings.ToLower(query))
	if !ok {
		return 0
	}
	return sc
}
