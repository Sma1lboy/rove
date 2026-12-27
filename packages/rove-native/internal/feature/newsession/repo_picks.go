package newsession

import (
	"math"
	"regexp"
	"slices"
	"strings"

	"rove-native/internal/i18n"
)

func adoptOptions(ns *session, query string) []repoOption {
	repos := ns.repoPicked.Get()
	probes := ns.probes.Get()
	selected := ns.adoptSel.Get()
	q := strings.ToLower(strings.TrimSpace(query))
	var out []repoOption
	for _, repo := range repos {
		for _, wt := range probes[repo].Worktrees {
			name := wt.Branch
			if name == "" {
				name = repoFolder(wt.Path)
			}
			if q != "" && !strings.Contains(strings.ToLower(name+"\n"+wt.Path+"\n"+repo), q) && !matchPathGlob(strings.TrimSpace(query), wt.Path) {
				continue
			}
			out = append(out, repoOption{
				Key:         "\x00adopt:" + repo + ":" + wt.Path,
				Text:        name,
				Dim:         repoFolder(repo) + " · " + wt.Path,
				Kind:        "adopt",
				Checked:     slices.Contains(selected, "\x00adopt:"+repo+":"+wt.Path),
				AdoptRepo:   repo,
				AdoptPath:   wt.Path,
				AdoptBranch: wt.Branch,
			})
		}
	}
	return out
}

// matchPathGlob is the TUI's adopt filter: * stays in one folder, ** crosses
// them, and a pattern may name the whole path or only the last folder.
func matchPathGlob(glob, path string) bool {
	if !strings.ContainsAny(glob, "*?") {
		return false
	}
	rx, err := regexp.Compile("^" + strings.NewReplacer(`\*\*`, ".*", `\*`, "[^/]*", `\?`, "[^/]").Replace(regexp.QuoteMeta(glob)) + "$")
	return err == nil && (rx.MatchString(path) || rx.MatchString(path[strings.LastIndex(path, "/")+1:]))
}

func (ns *session) toggleAdopt(key string) {
	ns.adoptSel.Set(toggleRepo(ns.adoptSel.Peek(), key, math.MaxInt))
}

func (ns *session) selectAllAdopt(options []repoOption) {
	keys := make([]string, 0, len(options))
	for _, o := range options {
		keys = append(keys, o.Key)
	}
	if !slices.ContainsFunc(keys, func(k string) bool { return !slices.Contains(ns.adoptSel.Peek(), k) }) {
		keys = nil
	}
	ns.adoptSel.Set(keys)
}

func (ns *session) adoptChoice(options []repoOption, fallback *repoOption) []repoOption {
	var out []repoOption
	for _, o := range options {
		if slices.Contains(ns.adoptSel.Peek(), o.Key) {
			out = append(out, o)
		}
	}
	if len(out) == 0 && fallback != nil {
		out = append(out, *fallback)
	}
	return out
}

func (ns *session) adoptWorktrees(list []repoOption, close func()) {
	if ns.adopting || len(list) == 0 {
		return
	}
	ns.adopting = true
	ns.clearError()
	go func() {
		var ids []string
		var done []repoOption
		var failed error
		for _, o := range list {
			args := map[string]any{"repo": o.AdoptRepo, "worktreePath": o.AdoptPath, "ifExists": "return"}
			if o.AdoptBranch != "" {
				args["branch"] = o.AdoptBranch
			}
			var reply struct {
				TaskID string `json:"taskId"`
			}
			if failed = ns.req("worktree.adopt", args, &reply); failed != nil {
				break
			}
			done = append(done, o)
			if reply.TaskID != "" {
				ids = append(ids, reply.TaskID)
			}
		}
		ns.dispatch(func() {
			ns.adopting = false
			for _, o := range done {
				ns.adoptSel.Set(slices.DeleteFunc(slices.Clone(ns.adoptSel.Peek()), func(k string) bool { return k == o.Key }))
				delete(ns.probed, o.AdoptRepo)
				ns.probeRepos([]string{o.AdoptRepo})
			}
			if failed != nil {
				ns.errMsg.Set(i18n.Peek("newsession.adoptFailed") + " " + startErrorText(failed))
				return
			}
			close()
			if len(ids) > 0 {
				ns.beginSelect(ids[:1])
			}
		})
	}()
}

func (ns *session) pickUngrouped(close func()) {
	ns.repoTouched = true
	ns.clearError()
	ns.ungrouped.Set(true)
	ns.repoPicked.Set(nil)
	ns.toClones.Set(nil)
	close()
}

func (ns *session) setRemotePick(next remotePickState) {
	prev := ns.remotePick.Peek()
	if next.Ref != prev.Ref {
		ns.remoteBase.Set("")
	}
	ns.remotePick.Set(next)
}

func (ns *session) handleRepoPick(path string, add bool, close func()) {
	ns.clearError()
	if ns.machine.Peek() != "" {
		ns.repoTouched = true
		ns.setRemotePick(remotePickState{Set: true, Ref: path})
		if !add {
			close()
		}
		return
	}
	ns.repoTouched = true
	ns.ungrouped.Set(false)
	if add {
		limit := repoCap - len(ns.toClones.Peek())
		ns.repoPicked.Set(toggleRepo(ns.repoPicked.Peek(), path, limit))
		ns.probeRepos([]string{path})
		return
	}
	ns.toClones.Set(nil)
	ns.repoPicked.Set([]string{path})
	ns.probeRepos([]string{path})
	close()
}

func (ns *session) handleClonePick(source string, add bool, close func()) {
	ns.clearError()
	if ns.machine.Peek() != "" {
		ns.setRemotePick(remotePickState{Set: true, Ref: source, Clone: true})
		close()
		return
	}
	ns.repoTouched = true
	ns.ungrouped.Set(false)
	if add {
		limit := repoCap - len(ns.repoPicked.Peek())
		ns.toClones.Set(toggleRepo(ns.toClones.Peek(), source, limit))
		return
	}
	ns.toClones.Set([]string{source})
	ns.repoPicked.Set(nil)
	ns.repoQuery.Set("")
	close()
}

func (ns *session) pickFolderNative(title, start string, add bool, close func()) {
	if start == "" {
		start = ns.home.Peek()
	}
	start = expandTilde(start, ns.home.Peek())
	go func() {
		path, err := ns.pickFolder(title, start)
		ns.dispatch(func() {
			if err != nil {
				ns.clearError()
				ns.errMsg.Set(strings.Replace(i18n.T("newsession.pickFolderFailed"), "%s", startErrorText(err), 1))
				return
			}
			if path == "" {
				return
			}
			ns.repoTouched = true
			ns.handleRepoPick(path, add, close)
		})
	}()
}
