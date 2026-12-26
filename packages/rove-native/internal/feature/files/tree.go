package files

import (
	"fmt"
	"path"
	"sort"
	"strings"

	"github.com/egoist/mygo/style"

	"rove-native/internal/i18n"
	"rove-native/internal/theme"
)

type fileState int

const (
	stateNone fileState = iota
	stateRenamed
	stateAdded
	stateUntracked
	stateModified
	stateDeleted
	stateConflict
)

func stateOf(status string) fileState {
	switch status {
	case "U":
		return stateConflict
	case "D":
		return stateDeleted
	case "M", "T":
		return stateModified
	case "?":
		return stateUntracked
	case "A":
		return stateAdded
	case "R", "C":
		return stateRenamed
	default:
		return stateNone
	}
}

func (st fileState) letter() string {
	switch st {
	case stateConflict:
		return "!"
	case stateDeleted:
		return "D"
	case stateModified:
		return "M"
	case stateUntracked:
		return "U"
	case stateAdded:
		return "A"
	case stateRenamed:
		return "R"
	default:
		return ""
	}
}

func (st fileState) name() string {
	switch st {
	case stateConflict:
		return i18n.T("files.stateConflict")
	case stateDeleted:
		return i18n.T("files.stateDeleted")
	case stateModified:
		return i18n.T("files.stateModified")
	case stateUntracked:
		return i18n.T("files.stateUntracked")
	case stateAdded:
		return i18n.T("files.stateAdded")
	case stateRenamed:
		return i18n.T("files.stateRenamed")
	default:
		return ""
	}
}

func stateColor(p theme.Palette, st fileState) style.Color {
	switch st {
	case stateConflict, stateDeleted:
		return p.Error
	case stateModified:
		return p.Warning
	case stateUntracked, stateAdded:
		return p.Success
	case stateRenamed:
		return p.Accent
	default:
		return p.Muted
	}
}

func treeStates(rows []diffFileRow) map[string]fileState {
	files := map[string]fileState{}
	for _, scope := range []string{"branch", "working"} {
		for _, row := range rows {
			if row.Scope != scope {
				continue
			}
			if st := stateOf(row.Status); st != stateNone {
				files[row.Path] = st
			}
		}
	}
	out := make(map[string]fileState, len(files))
	for p, st := range files {
		out[p] = st
	}
	for p, st := range files {
		for i := range len(p) {
			if p[i] != '/' {
				continue
			}
			dir := p[:i+1]
			if seen, ok := out[dir]; !ok || st > seen {
				out[dir] = st
			}
		}
	}
	return out
}

type treeEntry struct {
	name string
	path string
	dir  bool
}

type treeIndex map[string][]treeEntry

func buildTreeIndex(files []string) treeIndex {
	idx := treeIndex{}
	seenDir := map[string]bool{"": true}
	add := func(dir string, e treeEntry) {
		idx[dir] = append(idx[dir], e)
	}
	for _, raw := range files {
		f := strings.TrimSuffix(raw, "/")
		if f == "" {
			continue
		}
		start := 0
		for {
			slash := strings.IndexByte(f[start:], '/')
			if slash < 0 {
				break
			}
			end := start + slash
			dir := f[:end]
			parent := ""
			if p := strings.LastIndexByte(dir, '/'); p >= 0 {
				parent = dir[:p]
			}
			if !seenDir[dir] {
				seenDir[dir] = true
				add(parent, treeEntry{name: path.Base(dir), path: dir, dir: true})
			}
			start = end + 1
		}
		parent := ""
		if p := strings.LastIndexByte(f, '/'); p >= 0 {
			parent = f[:p]
		}
		add(parent, treeEntry{name: path.Base(f), path: f})
	}
	for dir, list := range idx {
		sort.Slice(list, func(i, j int) bool { return compareFileEntries(list[i], list[j]) < 0 })
		idx[dir] = list
	}
	return idx
}

func compareFileEntries(a, b treeEntry) int {
	if a.dir != b.dir {
		if a.dir {
			return -1
		}
		return 1
	}
	if a.name < b.name {
		return -1
	}
	if a.name > b.name {
		return 1
	}
	return 0
}

type treeRow struct {
	path  string
	name  string
	dir   bool
	depth int
	state fileState
}

func flattenTree(idx treeIndex, expanded map[string]bool, states map[string]fileState) []treeRow {
	var out []treeRow
	var walk func(dir string, depth int)
	walk = func(dir string, depth int) {
		for _, e := range idx[dir] {
			st := states[e.path]
			if e.dir {
				st = states[e.path+"/"]
			}
			out = append(out, treeRow{path: e.path, name: e.name, dir: e.dir, depth: depth, state: st})
			if e.dir && expanded[e.path] {
				walk(e.path, depth+1)
			}
		}
	}
	walk("", 0)
	return out
}

func foldersAbove(p string) []string {
	var out []string
	for i := range len(p) {
		if p[i] == '/' {
			out = append(out, p[:i])
		}
	}
	return out
}

const (
	scopeAll = iota
	scopeWorking
	scopeCommitted
	scopeTurn
)

type changedFile struct {
	path     string
	name     string
	dirPath  string
	status   string
	state    fileState
	added    int
	deleted  int
	hasAdded bool
	hasDelta bool
}

func changedEntry(row diffFileRow, status string, added, deleted *int) changedFile {
	f := changedFile{path: row.Path, status: status, state: stateOf(status)}
	slash := strings.LastIndexByte(row.Path, '/')
	if slash >= 0 {
		f.dirPath = row.Path[:slash]
		f.name = row.Path[slash+1:]
	} else {
		f.name = row.Path
	}
	if added != nil {
		f.added = *added
		f.hasAdded = true
		if *added > 0 {
			f.hasDelta = true
		}
	}
	if deleted != nil {
		f.deleted = *deleted
		if *deleted > 0 {
			f.hasDelta = true
		}
	}
	return f
}

func changedFiles(rows []diffFileRow, scope int) []changedFile {
	byPath := map[string]changedFile{}
	set := func(f changedFile) {
		byPath[f.path] = f
	}
	for _, row := range rows {
		switch scope {
		case scopeAll:
			if row.Scope == "working" {
				set(changedEntry(row, row.Status, row.Added, row.Deleted))
			} else if _, ok := byPath[row.Path]; !ok {
				set(changedEntry(row, row.Status, row.Added, row.Deleted))
			}
		case scopeWorking:
			if row.Scope == "working" {
				set(changedEntry(row, row.Status, row.Added, row.Deleted))
			}
		case scopeCommitted:
			if row.Scope == "branch" {
				set(changedEntry(row, row.Status, row.Added, row.Deleted))
			} else if row.Scope == "working" && row.Committed != nil {
				set(changedEntry(row, row.Committed.Status, row.Committed.Added, row.Committed.Deleted))
			}
		}
	}
	out := make([]changedFile, 0, len(byPath))
	for _, f := range byPath {
		out = append(out, f)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].path < out[j].path })
	return out
}

func diffScopeArg(scope int, _ string) string {
	switch scope {
	case scopeWorking:
		return "working"
	case scopeCommitted:
		return "branch"
	case scopeTurn:
		return "turn"
	default:
		return "task"
	}
}

func noteText(n *diffNote) string {
	return noteTextWith(i18n.T, n)
}

func noteTextPeek(n *diffNote) string {
	return noteTextWith(i18n.Peek, n)
}

func noteTextWith(t func(string) string, n *diffNote) string {
	if n == nil {
		return t("files.noContent")
	}
	switch n.Kind {
	case "binary":
		return t("files.diffBinary")
	case "mode":
		return fmt.Sprintf(t("files.diffMode"), n.From, n.To)
	case "rename":
		return fmt.Sprintf(t("files.diffRenamed"), n.From)
	case "empty-file":
		if n.Change == "added" {
			return t("files.diffEmptyAdded")
		}
		return t("files.diffEmptyDeleted")
	case "large":
		return t("files.diffLarge")
	case "unlisted":
		return t("files.diffUnlisted")
	case "repo":
		return t("files.diffRepo")
	default:
		return t("files.noContent")
	}
}
