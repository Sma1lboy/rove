package newsession

import (
	"sort"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type repoOption struct {
	Key        string
	Text       string
	Detail     string
	Dim        string
	Checked    bool
	Kind       string
	Source     string
	AdoptRepo  string
	AdoptPath  string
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
			if !slicesContains(known, path) {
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
			Key: path, Text: base, Dim: dim, Checked: slicesContains(in.picked, path), Kind: "repo",
		})
	}
	rows = append(rows, in.adopt...)
	source := cloneSource(typed)
	clone := ""
	if source != "" && (strings.Contains(source, ":") || len(local) == 0) {
		clone = source
	}
	typedPath := ""
	if clone == "" && isPathInput(typed) && !slicesContains(known, typed) && (!in.remote || isAbsolutePath(typed)) {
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
			Checked: slicesContains(in.cloning, repo.NameWithOwner), Kind: "clone", Source: repo.NameWithOwner,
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
				Key: "clone:" + clone, Text: text, Checked: slicesContains(in.cloning, clone),
				Kind: "clone", Source: clone,
			}
		} else if typedPath != "" {
			extra = &repoOption{
				Key: typedPath, Text: typedPath, Checked: slicesContains(in.picked, typedPath), Kind: "repo",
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

func repoChip(app *state.App, ns *session) {
	open := ui.NewSignal(false)
	active := func() bool { return open.Get() }
	label := func() string {
		if m := ns.machine.Get(); m != "" {
			pick := ns.remotePick.Get()
			if !pick.Set {
				return i18n.T("newsession.chooseFolder")
			}
			if pick.Clone {
				return cloneLabel(pick.Ref)
			}
			list := ns.repoLists.Get()[m]
			refs := make([]string, 0, len(list.Repos))
			for _, r := range list.Repos {
				refs = append(refs, remoteRef(r))
			}
			name := repoChipLabel([]string{pick.Ref}, nil, refs)
			if name == "" {
				name = cloneLabel(pick.Ref)
			}
			return name
		}
		name := repoChipLabel(ns.repoPicked.Get(), ns.toClones.Get(), ns.reposSaved.Get())
		if name == "" {
			return i18n.T("newsession.chooseFolder")
		}
		return name
	}
	title := func() string {
		if ns.machine.Get() == "" {
			if n := len(ns.repoPicked.Get()) + len(ns.toClones.Get()); n > 1 {
				return strings.Replace(i18n.T("newsession.repoCount"), "%d", itoa(n), 1)
			}
		}
		return i18n.T("newsession.repo")
	}
	var anchor ui.Element
	anchor = chipButton(app, "newsession-repo-chip", label, title, active, func() { open.Set(!open.Peek()) }, func() {
		icon("folder").Style(
			s.Width(15), s.Height(15),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Text(label).Style(chipTextStyle(app, active), s.MaxWidth(280))
	})
	ui.PopoverBase(anchor, open, func(panel ui.Element) {
		panel.Style(popoverStyle(app, 276))
		browsing := ui.NewSignal(false)
		close := func() { open.Set(false) }
		startForFolder := func() string {
			repos := ns.repoPicked.Peek()
			if len(repos) > 0 {
				_, dir := splitRepoRow(repos[0])
				if dir != "" {
					return dir
				}
			}
			home := ns.home.Peek()
			if home != "" {
				return stripTrailingSlash(home) + "/"
			}
			return "~/"
		}
		openFolder := func(add bool) {
			if ns.pickFolder == nil {
				browsing.Set(true)
				return
			}
			ns.pickFolderNative(i18n.T("newsession.openFolderHeading"), startForFolder(), add, close)
		}
		ui.Show(browsing, func() {
			folderBrowser(app, ns, startForFolder(),
				func() []string { return ns.repoPicked.Peek() },
				func(path string, add bool) {
					ns.handleRepoPick(path, add, close)
				},
				func() { browsing.Set(false) })
		}, func() {
			repoMenu(app, ns, close, openFolder)
		})
	}, ui.Placement{Side: ui.SideTop, Align: s.Start, Offset: 8})
}

func repoMenu(app *state.App, ns *session, close func(), openFolder func(add bool)) {
	var input *ui.TextInputElement
	cursor := ui.NewSignal(0)
	ui.Watch(ns.repoQuery.Get, func(_, _ string) { cursor.Set(0) })

	compute := func(tracked bool) (repoMenuInput, []repoOption, []repoOption, *repoOption, string, bool) {
		machine := ns.machine.Get()
		if !tracked {
			machine = ns.machine.Peek()
		}
		remote := machine != ""
		lists := ns.repoLists.Get()
		if !tracked {
			lists = ns.repoLists.Peek()
		}
		currentList := lists[machine]
		githubState := ns.github.Get()
		if !tracked {
			githubState = ns.github.Peek()
		}
		saved := []string{}
		picked := []string{}
		primary := ""
		home := ""
		ungroupedOK := false
		ungroupedOn := false
		remoteName := ""
		remoteEmpty := ""
		remoteBlock := false
		if remote {
			remoteName = ns.remoteMachineName(machine)
			pick := ns.remotePick.Get()
			if !tracked {
				pick = ns.remotePick.Peek()
			}
			if pick.Set {
				picked = []string{pick.Ref}
			}
			problem := ns.remoteProblem(machine, currentList)
			remoteBlock = problem != ""
			if remoteBlock {
				remoteEmpty = problem
			} else if !currentList.Loaded {
				remoteEmpty = strings.Replace(i18n.T("newsession.remoteLoading"), "%s", remoteName, 1)
			} else {
				remoteEmpty = strings.Replace(i18n.T("newsession.remoteNone"), "%s", remoteName, 1)
			}
			for _, r := range currentList.Repos {
				saved = append(saved, remoteRef(r))
			}
		} else {
			saved = ns.reposSaved.Get()
			if !tracked {
				saved = ns.reposSaved.Peek()
			}
			picked = ns.repoPicked.Get()
			if !tracked {
				picked = ns.repoPicked.Peek()
			}
			if len(picked) > 0 {
				primary = picked[0]
			}
			home = ns.home.Get()
			if !tracked {
				home = ns.home.Peek()
			}
			ungroupedOK = true
			ungroupedOn = ns.ungrouped.Get()
			if !tracked {
				ungroupedOn = ns.ungrouped.Peek()
			}
		}
		cloning := ns.toClones.Get()
		if !tracked {
			cloning = ns.toClones.Peek()
		}
		query := ns.repoQuery.Get()
		if !tracked {
			query = ns.repoQuery.Peek()
		}
		in := repoMenuInput{
			query: query, remote: remote, remoteName: remoteName, remoteEmpty: remoteEmpty, remoteBlock: remoteBlock,
			saved: saved, picked: picked, primary: primary, home: home, cloning: cloning,
			ungroupedOn: ungroupedOn, ungroupedOK: ungroupedOK, github: githubState,
		}
		in.adopt = adoptOptions(ns, query)
		rows, more, extra, empty, _ := buildRepoMenu(in)
		return in, rows, more, extra, empty, remote
	}
	flat := func(rows, more []repoOption, extra *repoOption) []repoOption {
		var out []repoOption
		if extra != nil {
			out = append(out, *extra)
		}
		out = append(out, rows...)
		out = append(out, more...)
		return out
	}
	pickOption := func(opt repoOption, add bool) {
		if ui.Current().Modifiers()&(ui.Shift|ui.Cmd|ui.Ctrl) != 0 {
			add = true
		}
		switch opt.Kind {
		case "ungrouped":
			ns.pickUngrouped(close)
		case "adopt":
			ns.adoptWorktree(opt.AdoptRepo, opt.AdoptPath, opt.AdoptBranch, close)
		case "clone":
			ns.handleClonePick(opt.Source, add, close)
		default:
			ns.handleRepoPick(opt.Key, add, close)
		}
	}

	ui.Row().Style(s.Width(s.Fill)).Children(func() {
		input = textField(app, ns.repoQuery, "newsession-repo-search",
			func() string { return i18n.T("newsession.repoSearch") },
			func() string {
				if ns.machine.Get() != "" {
					return i18n.T("newsession.repoSearchRemote")
				}
				return i18n.T("newsession.repoSearch")
			})
		input.OnTextKey(func(k ui.TextKey) bool {
			if input != nil && input.Composing() {
				return false
			}
			_, rows, more, extra, _, _ := compute(false)
			list := flat(rows, more, extra)
			at := clampInt(cursor.Peek(), len(list))
			switch k.Key {
			case ui.KeyDown:
				if len(list) > 0 {
					cursor.Set((at + 1) % len(list))
				}
				return true
			case ui.KeyUp:
				if len(list) > 0 {
					cursor.Set((at - 1 + len(list)) % len(list))
				}
				return true
			case ui.KeyEnter:
				if len(list) == 0 {
					return false
				}
				add := k.Mods&(ui.Shift|ui.Cmd|ui.Ctrl) != 0
				pickOption(list[at], add)
				return true
			}
			return false
		})
	})
	ui.Dynamic(func() {
		in, rows, more, extra, empty, remote := compute(true)
		list := flat(rows, more, extra)
		if len(list) == 0 {
			ui.Text(empty).Style(
				s.Padding(12, 10), s.FontSize(typeScale(app).Meta),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		} else {
			at := clampInt(cursor.Get(), len(list))
			ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(420)).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.Gap(1)).Children(func() {
					index := 0
					adoptHeading := false
					renderOpt := func(opt repoOption) {
						idx := index
						o := opt
						index++
						repoOptionRow(app, "newsession-repo:"+o.Key, o, at == idx, func() {
							pickOption(o, false)
						}, func() {
							cursor.Set(idx)
						})
					}
					if extra != nil {
						renderOpt(*extra)
					}
					for i, opt := range rows {
						if i == 1 && len(rows) > 0 && rows[0].Kind == "ungrouped" {
							menuRule(app)
						}
						if opt.Kind == "adopt" && !adoptHeading {
							adoptHeading = true
							menuRule(app)
							menuHeading(app, i18n.T("newsession.adoptGroup"))
						}
						renderOpt(opt)
					}
					if len(more) > 0 {
						ui.Text(i18n.T("newsession.githubGroup")).Style(
							s.Padding(6, 12, 2, 12), s.FontSize(typeScale(app).Meta), s.FontWeight(s.Medium),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
						for _, opt := range more {
							renderOpt(opt)
						}
					}
				})
			})
		}
		if !remote && !in.remoteBlock {
			menuRule(app)
			hovered := ui.NewSignal(false)
			bottom := ui.Row().Key("newsession-repo-open-folder").
				Label(func() string { return i18n.T("newsession.openFolder") }).
				KeepFocus()
			bottom.OnHover(hovered.Set)
			boxButton(bottom, func() {
				openFolder(ui.Current().Modifiers()&(ui.Shift|ui.Cmd|ui.Ctrl) != 0)
			})
			bottom.Style(
				s.Height(34), s.Width(s.Fill), s.Padding(0, 12), s.Gap(8), s.Align(s.Center),
				s.Radius(8), s.Cursor(s.CursorPointer),
				s.Background(func() s.Color {
					if hovered.Get() {
						return app.Palette.Get().Hover
					}
					return s.Transparent
				}),
			).Children(func() {
				ui.Text(func() string { return i18n.T("newsession.openFolder") }).Style(
					s.FontSize(typeScale(app).Body), s.FontWeight(s.Medium),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			})
		}
	})
	ui.AfterFrame(func() {
		if input != nil && input.Valid() {
			input.Focus()
		}
	})
}

func repoOptionRow(app *state.App, key string, opt repoOption, highlighted bool, onPick func(), onHover func()) {
	hovered := ui.NewSignal(false)
	row := ui.Column().Key(key).Label(func() string {
		if opt.Detail != "" {
			return opt.Text + " · " + opt.Detail
		}
		if opt.Dim != "" {
			return opt.Text + " · " + opt.Dim
		}
		return opt.Text
	}).KeepFocus()
	row.OnHover(hovered.Set)
	row.OnPointer(func(ev ui.PointerEvent) {
		if ev.Kind == ui.PointerMove {
			onHover()
		}
	})
	boxButton(row, onPick)
	row.Style(
		s.Width(s.Fill), s.MinHeight(32), s.Padding(4, 12), s.Gap(2), s.Justify(s.Center),
		s.Radius(8), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if opt.Checked {
				return p.Menu
			}
			if highlighted || hovered.Get() {
				return p.Hover
			}
			return s.Transparent
		}),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Column().Style(s.Grow(1), s.Gap(1), s.MinWidth(0)).Children(func() {
				ui.Text(opt.Text).Style(
					s.FontSize(typeScale(app).Body), s.FontWeight(s.Medium), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				if opt.Detail != "" {
					ui.Text(opt.Detail).Style(
						s.FontSize(typeScale(app).Meta),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				}
			})
			if opt.Dim != "" {
				ui.Text(opt.Dim).Style(
					s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.MaxWidth(s.Percent(45)),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			}
			if opt.Checked {
				icon("check").Style(
					s.Width(14), s.Height(14), s.NoShrink(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
				)
			}
		})
	})
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var digits []byte
	for n > 0 {
		digits = append([]byte{byte('0' + n%10)}, digits...)
		n /= 10
	}
	return string(digits)
}

func adoptOptions(ns *session, query string) []repoOption {
	repos := ns.repoPicked.Peek()
	probes := ns.probes.Peek()
	q := strings.ToLower(strings.TrimSpace(query))
	var out []repoOption
	for _, repo := range repos {
		for _, wt := range probes[repo].Worktrees {
			name := wt.Branch
			if name == "" {
				name = repoFolder(wt.Path)
			}
			if q != "" && !strings.Contains(strings.ToLower(name+"\n"+wt.Path+"\n"+repo), q) {
				continue
			}
			out = append(out, repoOption{
				Key:         "\x00adopt:" + repo + ":" + wt.Path,
				Text:        name,
				Dim:         repoFolder(repo) + " · " + wt.Path,
				Kind:        "adopt",
				AdoptRepo:   repo,
				AdoptPath:   wt.Path,
				AdoptBranch: wt.Branch,
			})
		}
	}
	return out
}

func (ns *session) adoptWorktree(repo, path, branch string, close func()) {
	ns.clearError()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
		defer cancel()
		args := map[string]any{"repo": repo, "worktreePath": path, "ifExists": "return"}
		if branch != "" {
			args["branch"] = branch
		}
		var reply struct {
			TaskID string `json:"taskId"`
		}
		err := ns.req("worktree.adopt", args, &reply)
		ns.dispatch(func() {
			if err != nil {
				ns.errMsg.Set(i18n.Peek("newsession.adoptFailed") + " " + startErrorText(err))
				return
			}
			close()
			if reply.TaskID != "" {
				ns.beginSelect([]string{reply.TaskID})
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
