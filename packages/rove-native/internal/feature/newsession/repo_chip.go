package newsession

import (
	"fmt"
	"rove-native/internal/feature/composer"
	"rove-native/internal/kit"
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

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
				return strings.Replace(i18n.T("newsession.repoCount"), "%d", strconv.Itoa(n), 1)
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
			ns.toggleAdopt(opt.Key)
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
			in, rows, more, extra, _, _ := compute(false)
			list := flat(rows, more, extra)
			at := clampInt(cursor.Peek(), len(list))
			onAdopt := len(list) > 0 && list[at].Kind == "adopt"
			if onAdopt && k.Key == ui.KeyA && k.Mods == ui.Ctrl {
				ns.selectAllAdopt(in.adopt)
				return true
			}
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
				if onAdopt {
					ns.adoptWorktrees(ns.adoptChoice(in.adopt, &list[at]), close)
					return true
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
				s.Padding(12, 10), s.FontSize(kit.Type(app).Meta),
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
					if len(in.adopt) > 0 {
						menuRow(app, "newsession-repo-adopt-all", nil, i18n.Peek("newsession.adoptAll"), "", nil, func() {
							ns.selectAllAdopt(in.adopt)
						})
						if chosen := ns.adoptChoice(in.adopt, nil); len(chosen) > 0 {
							menuRow(app, "newsession-repo-adopt-commit", nil,
								fmt.Sprintf(i18n.Peek("newsession.adoptSelected"), len(chosen)), "", nil, func() {
									ns.adoptWorktrees(chosen, close)
								})
						}
					}
					if len(more) > 0 {
						ui.Text(i18n.T("newsession.githubGroup")).Style(
							s.Padding(6, 12, 2, 12), s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium),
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
			composer.BoxButton(bottom, func() {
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
					s.FontSize(kit.Type(app).Body), s.FontWeight(s.Medium),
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
	composer.BoxButton(row, onPick)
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
					s.FontSize(kit.Type(app).Body), s.FontWeight(s.Medium), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				if opt.Detail != "" {
					ui.Text(opt.Detail).Style(
						s.FontSize(kit.Type(app).Meta),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				}
			})
			if opt.Dim != "" {
				ui.Text(opt.Dim).Style(
					s.FontSize(kit.Type(app).Meta), s.SingleLine(true), s.MaxWidth(s.Percent(45)),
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
