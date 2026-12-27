package newsession

import (
	"fmt"
	"regexp"
	"slices"
	"strings"
)

func offeredEngines(engines []engineRow, keep string) []engineRow {
	out := make([]engineRow, 0, len(engines))
	for _, e := range engines {
		enabled := e.Enabled == nil || *e.Enabled
		installed := e.Installed == nil || *e.Installed
		if (enabled && installed) || e.ID == keep {
			out = append(out, e)
		}
	}
	return out
}

func engineReady(e engineRow) bool {
	return e.Ready == nil || *e.Ready
}

func defaultEngineID(offered []engineRow, preferred string) string {
	for _, e := range offered {
		if e.ID == preferred {
			return e.ID
		}
	}
	for _, e := range offered {
		if engineReady(e) {
			return e.ID
		}
	}
	if len(offered) > 0 {
		return offered[0].ID
	}
	return ""
}

func toggleEngine(ids []string, id string) []string {
	if !slices.Contains(ids, id) {
		return append(slices.Clone(ids), id)
	}
	if len(ids) <= 1 {
		return slices.Clone(ids)
	}
	out := make([]string, 0, len(ids)-1)
	for _, cur := range ids {
		if cur != id {
			out = append(out, cur)
		}
	}
	return out
}

func engineChipLabel(names []string) string {
	if len(names) == 0 {
		return ""
	}
	if len(names) == 1 {
		return names[0]
	}
	rest := len(names) - 2
	if rest > 0 {
		return fmt.Sprintf("%s + %s +%d", names[0], names[1], rest)
	}
	return names[0] + " + " + names[1]
}

func toggleRepo(repos []string, path string, limit int) []string {
	if slices.Contains(repos, path) {
		return slices.DeleteFunc(slices.Clone(repos), func(p string) bool { return p == path })
	}
	if len(repos) >= limit {
		return slices.Clone(repos)
	}
	return append(slices.Clone(repos), path)
}

func startsInPlace(worktree, plain bool, picked int) bool {
	return (!worktree || plain) && picked == 1
}

func remoteRef(repo remoteRepo) string {
	if !strings.HasPrefix(repo.ID, "root:") {
		return repo.ID
	}
	if repo.Primary != nil && *repo.Primary != "" {
		return *repo.Primary
	}
	if len(repo.Checkouts) > 0 {
		return repo.Checkouts[0]
	}
	return repo.ID
}

func remoteCheckout(pick remotePickState, repos []remoteRepo) string {
	if !pick.Set || pick.Clone {
		return ""
	}
	if isAbsolutePath(pick.Ref) {
		return pick.Ref
	}
	for _, repo := range repos {
		if repo.ID == pick.Ref {
			if repo.Primary != nil && *repo.Primary != "" {
				return *repo.Primary
			}
			if len(repo.Checkouts) > 0 {
				return repo.Checkouts[0]
			}
		}
	}
	return ""
}

func seedRemotePick(seed string, repos []remoteRepo) remotePickState {
	if seed == "" {
		if len(repos) == 1 {
			return remotePickState{Set: true, Ref: remoteRef(repos[0])}
		}
		return remotePickState{}
	}
	for _, repo := range repos {
		if repo.ID == seed || slices.Contains(repo.Checkouts, seed) {
			return remotePickState{Set: true, Ref: remoteRef(repo)}
		}
	}
	if isAbsolutePath(seed) {
		return remotePickState{Set: true, Ref: seed}
	}
	return remotePickState{}
}

func carriedPick(ref string, from, to []remoteRepo) remotePickState {
	id := ref
	for _, repo := range from {
		if repo.ID == ref || slices.Contains(repo.Checkouts, ref) {
			id = repo.ID
			break
		}
	}
	for _, repo := range to {
		if repo.ID == id {
			return remotePickState{Set: true, Ref: remoteRef(repo)}
		}
	}
	if strings.HasPrefix(id, "root:") || isAbsolutePath(id) {
		return remotePickState{}
	}
	if id == "" {
		return remotePickState{}
	}
	return remotePickState{Set: true, Ref: id, Clone: true}
}

func enginesThere(here []engineRow, there []remoteEngine) ([]engineRow, map[string]bool) {
	usable := map[string]bool{}
	for _, e := range there {
		if e.Installed == nil || *e.Installed {
			usable[e.ID] = true
		}
	}
	missing := map[string]bool{}
	if len(there) > 0 {
		for _, e := range here {
			if !usable[e.ID] {
				missing[e.ID] = true
			}
		}
	}
	known := map[string]bool{}
	for _, e := range here {
		known[e.ID] = true
	}
	rows := slices.Clone(here)
	for _, e := range there {
		if usable[e.ID] && !known[e.ID] {
			name := e.Name
			if name == "" {
				name = e.ID
			}
			rows = append(rows, engineRow{ID: e.ID, Name: name})
		}
	}
	return rows, missing
}

func fitSet(engine *engineRow, want engineSet) engineSet {
	out := engineSet{
		Engine: want.Engine,
		Model:  strings.TrimSpace(want.Model),
		Effort: strings.TrimSpace(want.Effort),
	}
	if engine != nil {
		out.Engine = engine.ID
		if engine.AcceptsModel != nil && !*engine.AcceptsModel {
			out.Model = ""
		}
		if !slices.Contains(engine.EffortLevels, out.Effort) {
			out.Effort = ""
		}
	}
	return out
}

func setPins(set engineSet) enginePins {
	return enginePins{Model: strings.TrimSpace(set.Model), Effort: strings.TrimSpace(set.Effort)}
}

var claudeModelRe = regexp.MustCompile(`^(fable|opus|sonnet|haiku)(?:-(\d+)(?:-(\d+))?)?(?:-\d{8})?(\[[^\]]+\])?$`)

func formatModelLabel(engineID, id string, models []modelOption) string {
	raw := strings.TrimSpace(id)
	if raw == "" {
		return ""
	}
	for _, m := range models {
		if m.ID == raw && m.Label != "" {
			return m.Label
		}
	}
	norm := strings.ToLower(raw)
	if engineID == "" || engineID == "claude" {
		norm = strings.TrimPrefix(norm, "claude-")
		if match := claudeModelRe.FindStringSubmatch(norm); match != nil {
			family := strings.ToUpper(match[1][:1]) + match[1][1:]
			version := match[2]
			if match[3] != "" {
				version += "." + match[3]
			}
			out := family
			if version != "" {
				out += " " + version
			}
			if match[4] != "" {
				out += " " + match[4]
			}
			return out
		}
	}
	return raw
}

func modelLabel(engine *engineRow, model string) string {
	if engine == nil {
		return formatModelLabel("", model, nil)
	}
	return formatModelLabel(engine.ID, model, engine.Models)
}

func setLabel(engine *engineRow, set engineSet, fallback string) string {
	name := fallback
	if engine != nil && engine.Name != "" {
		name = engine.Name
	}
	parts := []string{name}
	if set.Model != "" {
		parts = append(parts, modelLabel(engine, set.Model))
	}
	if set.Effort != "" {
		parts = append(parts, set.Effort)
	}
	return strings.Join(parts, " · ")
}
