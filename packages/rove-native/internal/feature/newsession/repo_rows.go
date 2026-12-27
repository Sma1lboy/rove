package newsession

import (
	"slices"
	"sort"
	"strings"

	"rove-native/internal/i18n"
)

type repoOption struct {
	Key         string
	Text        string
	Detail      string
	Dim         string
	Checked     bool
	Kind        string
	Source      string
	AdoptRepo   string
	AdoptPath   string
	AdoptBranch string
}

type repoMenuInput struct {
	query       string
	remote      bool
	remoteName  string
	remoteEmpty string
	remoteBlock bool
	saved       []string
	picked      []string
	primary     string
	home        string
	cloning     []string
	ungroupedOn bool
	ungroupedOK bool
	github      githubRepos
	adopt       []repoOption
}

func buildRepoMenu(in repoMenuInput) (rows []repoOption, more []repoOption, extra *repoOption, empty string, listedCount int) {
	typed := strings.TrimSpace(in.query)
	needle := strings.ToLower(typed)
	named := githubRepoName(typed)
	known := slicesClone(in.saved)
	if !in.remote {
		for _, path := range in.picked {
			if !slices.Contains(known, path) {
				known = append(known, path)
			}
		}
	}
	var local []string
	for _, path := range known {
		base := strings.ToLower(repoFolder(path))
		match := repoMatches(path, needle)
		if !match && named != "" {
			if slash := strings.Index(named, "/"); slash >= 0 && "/"+base == named[slash:] {
				match = true
			}
		}
		if match {
			local = append(local, path)
		}
	}
	sort.SliceStable(local, func(i, j int) bool {
		return repoMatchRank(local[i], needle) < repoMatchRank(local[j], needle)
	})
	noFolder := i18n.T("newsession.noFolder")
	if in.ungroupedOK && (typed == "" || strings.Contains(strings.ToLower(noFolder), needle)) {
		rows = append(rows, repoOption{
			Key: "\x00no-folder", Text: noFolder, Kind: "ungrouped", Checked: in.ungroupedOn,
		})
	}
	names := make([]string, 0, len(known))
	for _, path := range known {
		names = append(names, strings.ToLower(repoFolder(path)))
	}
	shared := func(base string) bool {
		n := 0
		for _, name := range names {
			if name == strings.ToLower(base) {
				n++
			}
		}
		return n > 1
	}
	pickedCount := len(in.picked) + len(in.cloning)
	for _, path := range local {
		base, dir := splitRepoRow(path)
		where := ""
		if shared(base) {
			where = dir
		}
		lead := ""
		if path == in.primary && pickedCount > 1 {
			lead = i18n.T("newsession.primary")
		}
		dim := strings.TrimRight(strings.Join(nonEmpty(lead, where), ", "), "/")
		rows = append(rows, repoOption{
			Key: path, Text: base, Dim: dim, Checked: slices.Contains(in.picked, path), Kind: "repo",
		})
	}
	rows = append(rows, in.adopt...)
	source := cloneSource(typed)
	clone := ""
	if source != "" && (strings.Contains(source, ":") || len(local) == 0) {
		clone = source
	}
	typedPath := ""
	if clone == "" && isPathInput(typed) && !slices.Contains(known, typed) && (!in.remote || isAbsolutePath(typed)) {
		typedPath = stripTrailingSlash(expandTilde(typed, in.home))
	}
	for _, repo := range in.github.Repos {
		name := strings.ToLower(repo.NameWithOwner)
		if !strings.Contains(name, needle) && (named == "" || !strings.Contains(name, named)) {
			continue
		}
		if githubRepoHeld(known, repo.NameWithOwner) {
			continue
		}
		more = append(more, repoOption{
			Key: "clone:" + repo.NameWithOwner, Text: repo.NameWithOwner, Detail: repo.Description,
			Checked: slices.Contains(in.cloning, repo.NameWithOwner), Kind: "clone", Source: repo.NameWithOwner,
		})
	}
	sort.SliceStable(more, func(i, j int) bool {
		a := strings.ToLower(more[i].Text) == named
		b := strings.ToLower(more[j].Text) == named
		return a && !b
	})
	listed := named != "" && !strings.HasPrefix(strings.ToLower(typed), "ssh:") &&
		!strings.HasPrefix(strings.ToLower(typed), "git@") && len(more) > 0 &&
		strings.ToLower(more[0].Text) == named
	if !listed {
		if clone != "" {
			text := ""
			if in.remote {
				text = cloneRowOnText(clone, in.remoteName)
			} else {
				text = strings.Replace(i18n.T("newsession.cloneRow"), "%s", clone, 1)
			}
			extra = &repoOption{
				Key: "clone:" + clone, Text: text, Checked: slices.Contains(in.cloning, clone),
				Kind: "clone", Source: clone,
			}
		} else if typedPath != "" {
			extra = &repoOption{
				Key: typedPath, Text: typedPath, Checked: slices.Contains(in.picked, typedPath), Kind: "repo",
			}
		}
	}
	if in.remoteBlock {
		empty = in.remoteEmpty
	} else if in.remote {
		empty = in.remoteEmpty
	} else if in.github.Loaded {
		empty = i18n.T("newsession.repoEmpty")
	} else {
		empty = i18n.T("newsession.githubLoading")
	}
	listedCount = len(rows) + len(more)
	if extra != nil {
		listedCount++
	}
	return
}

func nonEmpty(a, b string) []string {
	var out []string
	if a != "" {
		out = append(out, a)
	}
	if b != "" {
		out = append(out, b)
	}
	return out
}

func replace2(template, a, b string) string {
	template = strings.Replace(template, "%s", a, 1)
	return strings.Replace(template, "%s", b, 1)
}

func localizedPair(key, first, second string, zhSwap bool) string {
	if zhSwap && i18n.LocalePeek() == "zh" {
		first, second = second, first
	}
	return replace2(i18n.Peek(key), first, second)
}

func cloneRowOnText(source, machine string) string {
	return localizedPair("newsession.cloneRowOn", source, machine, true)
}

func cloningOnText(source, machine string) string {
	return localizedPair("newsession.cloningOn", source, machine, true)
}

func engineMissingOnText(engine, machine string) string {
	return localizedPair("newsession.engineMissingOn", engine, machine, true)
}
