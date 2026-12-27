package newsession

import (
	"maps"
	"slices"
)

func equalStrings(a, b []string) bool {
	return slices.Equal(a, b)
}

func equalModels(a, b []modelOption) bool {
	return slices.Equal(a, b)
}

func equalEngines(a, b []engineRow) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		x, y := a[i], b[i]
		if x.ID != y.ID || x.Name != y.Name || x.Protocol != y.Protocol || x.SVG != y.SVG ||
			!boolPtrEqual(x.Enabled, y.Enabled) || !boolPtrEqual(x.Installed, y.Installed) ||
			!boolPtrEqual(x.Ready, y.Ready) || !boolPtrEqual(x.AcceptsModel, y.AcceptsModel) ||
			!equalModels(x.Models, y.Models) || !slices.Equal(x.EffortLevels, y.EffortLevels) {
			return false
		}
	}
	return true
}

func equalMachines(a, b []machineRow) bool {
	return slices.Equal(a, b)
}

func equalProbes(a, b map[string]probeResult) bool {
	if len(a) != len(b) {
		return false
	}
	for k, x := range a {
		y, ok := b[k]
		if !ok || x.OK != y.OK || x.Repo != y.Repo || x.Reason != y.Reason ||
			!boolPtrEqual(x.Git, y.Git) || x.Denied != y.Denied ||
			!slices.Equal(x.Branches, y.Branches) || !strPtrEqual(x.Current, y.Current) {
			return false
		}
	}
	return true
}

func equalRepoLists(a, b map[string]remoteRepoList) bool {
	if len(a) != len(b) {
		return false
	}
	for k, x := range a {
		y, ok := b[k]
		if !ok || x.Loaded != y.Loaded || x.Reason != y.Reason || x.Message != y.Message || x.Failed != y.Failed {
			return false
		}
		if len(x.Repos) != len(y.Repos) {
			return false
		}
		for i := range x.Repos {
			r1, r2 := x.Repos[i], y.Repos[i]
			if r1.ID != r2.ID || !strPtrEqual(r1.Primary, r2.Primary) || !slices.Equal(r1.Checkouts, r2.Checkouts) {
				return false
			}
		}
	}
	return true
}

func equalRemoteEngines(a, b map[string][]remoteEngine) bool {
	if len(a) != len(b) {
		return false
	}
	for k, x := range a {
		y, ok := b[k]
		if !ok || len(x) != len(y) {
			return false
		}
		for i := range x {
			if x[i].ID != y[i].ID || x[i].Name != y[i].Name || !boolPtrEqual(x[i].Installed, y[i].Installed) {
				return false
			}
		}
	}
	return true
}

func equalAttachments(a, b []attachment) bool {
	return slices.Equal(a, b)
}

func equalBases(a, b map[string]string) bool {
	return maps.Equal(a, b)
}

func equalSets(a, b map[string]enginePins) bool {
	return maps.Equal(a, b)
}

func equalPending(a, b []pendingAttachment) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i].Key != b[i].Key || a[i].Name != b[i].Name || a[i].Thumb != b[i].Thumb || a[i].Failed != b[i].Failed {
			return false
		}
	}
	return true
}

func boolPtrEqual(a, b *bool) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

func strPtrEqual(a, b *string) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

func derefStr(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func plainGit(p probeResult) bool {
	return p.OK && p.Git != nil && !*p.Git
}
