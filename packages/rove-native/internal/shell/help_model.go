package shell

import (
	"cmp"
	"fmt"
	"slices"
	"strings"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/keys"
	"rove-native/internal/state"
)

type helpRow struct {
	key     string
	section bool
	first   bool
	last    bool
	title   string
	cap     string
	alias   string
	primary string
}

func bindingDesc(row keys.Row) string {
	if i18n.Current() == "en" {
		return row.DescEN
	}
	return row.DescZH
}

func bindingLabel(row keys.Row) string {
	label := bindingDesc(row)
	for _, dash := range []string{" — ", "——"} {
		if at := strings.Index(label, dash); at > 0 {
			label = label[:at]
		}
	}
	return label
}

func categoryName(name string) string { return i18n.T("shell.cat." + name) }

func scopeName(scope string) string {
	return categoryName(strings.ToUpper(scope[:1]) + scope[1:])
}

func displayCap(primary string) string {
	parts := strings.Split(primary, " + ")
	for i, part := range parts {
		parts[i] = keys.FormatChord(part)
	}
	return strings.Join(parts, " + ")
}

func helpEntry(kind string, row keys.Row, primary string, others []string) helpRow {
	aliases := make([]string, len(others))
	for i, other := range others {
		aliases[i] = displayCap(other)
	}
	alias := ""
	if len(aliases) > 0 {
		alias = "(" + strings.Join(aliases, ", ") + ")"
	}
	return helpRow{key: kind + ":" + row.ID, title: bindingDesc(row), cap: displayCap(primary), alias: alias, primary: primary}
}

func helpRows(app *state.App, reg *feature.Registry, surface keys.Surface, query string) []helpRow {
	store := keys.For(app)
	if store == nil {
		return nil
	}
	snap := store.SnapSignal().Get()
	bound := map[string]bool{}
	for _, cmd := range keys.AllCommands(snap) {
		bound[cmd.ID] = keys.Exists(reg, cmd.ID)
	}
	direct, prefixed := keys.Reach(app, reg, surface)
	prefix := snap.PrefixKey()
	var here, onePress, after []helpRow
	var otherScopes []string
	other := map[string][]helpRow{}
	for _, row := range snap.Rows {
		if !bound[row.ID] {
			continue
		}
		cap := row.Hint
		if len(row.Keys) > 0 && cap == "" {
			cap = row.Keys[0]
		} else if len(row.Keys) == 0 && len(row.PrefixKeys) > 0 {
			cap = ""
		}
		scope := string(row.Scope)
		reachable := row.Scope == keys.ScopeGlobal || scope == string(surface) ||
			surface == keys.SurfaceTerminal && row.Scope == keys.ScopeWorkspace
		if cap != "" {
			aliases := slices.DeleteFunc(slices.Clone(row.Keys), func(key string) bool { return key == cap })
			single := row.Presentation == "onePress"
			switch {
			case direct[row.ID] && single:
				onePress = append(onePress, helpEntry("direct", row, cap, aliases))
			case direct[row.ID] && reachable:
				here = append(here, helpEntry("here", row, cap, aliases))
			case !reachable:
				if _, seen := other[scope]; !seen {
					otherScopes = append(otherScopes, scope)
				}
				other[scope] = append(other[scope], helpEntry("other", row, cap, aliases))
			}
		}
		if prefix != "" && prefixed[row.ID] && len(row.PrefixKeys) > 0 {
			strokes := make([]string, len(row.PrefixKeys))
			for i, key := range row.PrefixKeys {
				strokes[i] = prefix + " + " + key
			}
			after = append(after, helpEntry("prefix", row, strokes[0], strokes[1:]))
		}
	}
	var out []helpRow
	add := func(id, title string, rows []helpRow) {
		rows = slices.DeleteFunc(rows, func(row helpRow) bool { return !matchesAction(query, row.title, row.primary) })
		if len(rows) == 0 {
			return
		}
		rows[len(rows)-1].last = true
		out = append(append(out, helpRow{key: "section:" + id, section: true, title: title, first: len(out) == 0}), rows...)
	}
	add("here", fmt.Sprintf(i18n.T("shell.helpHere"), scopeName(cmp.Or(string(surface), "global"))), here)
	add("direct", i18n.T("shell.helpDirect"), onePress)
	add("prefix", i18n.T("shell.helpPrefix"), after)
	for _, scope := range otherScopes {
		add("other:"+scope, fmt.Sprintf(i18n.T("shell.helpOther"), scopeName(scope)), other[scope])
	}
	return out
}
