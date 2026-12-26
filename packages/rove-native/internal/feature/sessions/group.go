package sessions

import (
	"path/filepath"
	"sort"
	"strings"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
)

const (
	KindGroup = "group"
	KindTask  = "task"

	UngroupedKey = "~ungrouped"
)

type Item struct {
	Key   string
	Kind  string
	Label string
	Group string
	ID    string
}

func Build(tasks []bridge.TaskRow, collapsed map[string]bool) []Item {
	type bucket struct {
		key   string
		label string
		tasks []bridge.TaskRow
	}
	groups := map[string]*bucket{}
	for _, t := range tasks {
		if t.Archived || t.Routine {
			continue
		}
		key := UngroupedKey
		label := i18n.T("sessions.ungrouped")
		if !t.NoProject && t.Repo != "" && t.Repo != "." {
			key = t.Repo
			if t.RepoID != "" {
				key = t.RepoID
			}
			label = repoLabel(t.Repo)
		}
		b := groups[key]
		if b == nil {
			b = &bucket{key: key, label: label}
			groups[key] = b
		}
		b.tasks = append(b.tasks, t)
	}
	list := make([]*bucket, 0, len(groups))
	for _, b := range groups {
		sort.SliceStable(b.tasks, func(i, j int) bool {
			a, c := b.tasks[i], b.tasks[j]
			if a.Pinned != c.Pinned {
				return a.Pinned
			}
			if at, ct := stamp(a.CreatedAt), stamp(c.CreatedAt); at != ct {
				return at > ct
			}
			return a.ID < c.ID
		})
		list = append(list, b)
	}
	sort.SliceStable(list, func(i, j int) bool {
		ui, uj := list[i].key == UngroupedKey, list[j].key == UngroupedKey
		if ui != uj {
			return ui
		}
		ai, aj := newest(list[i].tasks), newest(list[j].tasks)
		if ai != aj {
			return ai > aj
		}
		return list[i].label < list[j].label
	})
	var out []Item
	for _, b := range list {
		out = append(out, Item{Key: "g:" + b.key, Kind: KindGroup, Label: b.label, Group: b.key})
		if collapsed[b.key] {
			continue
		}
		for _, t := range b.tasks {
			out = append(out, Item{Key: "t:" + t.ID, Kind: KindTask, Group: b.key, ID: t.ID})
		}
	}
	return out
}

func repoLabel(repo string) string {
	trimmed := strings.TrimRight(repo, "/\\")
	base := filepath.Base(trimmed)
	if base == "." || base == "/" || base == "" {
		return repo
	}
	return base
}

func stamp(iso string) int64 {
	if iso == "" {
		return 0
	}
	t, err := time.Parse(time.RFC3339Nano, iso)
	if err != nil {
		return 0
	}
	return t.UnixMilli()
}

func newest(tasks []bridge.TaskRow) int64 {
	var best int64
	for _, t := range tasks {
		if v := stamp(t.CreatedAt); v > best {
			best = v
		}
	}
	return best
}
