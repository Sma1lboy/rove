package newsession

import (
	"rove-native/internal/kit"
	"slices"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func branchPickerChip(app *state.App, ns *session, key, label string, branches []string, current string, onPick func(string)) {
	open := ui.NewSignal(false)
	var anchor ui.Element
	anchor = chipButton(app, key, func() string { return label },
		func() string { return i18n.T("newsession.branch") },
		func() bool { return open.Get() }, func() { open.Set(!open.Peek()) }, func() {
			ui.Text(label).Style(chipTextStyle(app, func() bool { return open.Get() }), s.MaxWidth(220))
		})
	ui.PopoverBase(anchor, open, func(panel ui.Element) {
		panel.Style(popoverStyle(app, 276))
		branchSearchList(app, func() string { return i18n.T("newsession.branchSearch") }, branches, current, func(ref string) {
			onPick(ref)
			open.Set(false)
		})
	}, ui.Placement{Side: ui.SideTop, Align: s.Start, Offset: 8})
}

func branchSearchRows(branches []string, query string) []string {
	rows := filterBranches(branches, query)
	if typed := strings.TrimSpace(query); typed != "" && !slices.Contains(rows, typed) {
		rows = append(slices.Clone(rows), typed)
	}
	return rows
}

func branchSearchList(app *state.App, placeholder func() string, branches []string, current string, onPick func(string)) {
	query := ui.NewSignal("")
	cursor := ui.NewSignal(0)
	var input *ui.TextInputElement
	input = textField(app, query, "newsession-branch-search", placeholder, placeholder)
	input.OnTextKey(func(k ui.TextKey) bool {
		if input != nil && input.Composing() {
			return false
		}
		rows := branchSearchRows(branches, query.Peek())
		at := clampInt(cursor.Peek(), len(rows))
		switch k.Key {
		case ui.KeyDown:
			if len(rows) > 0 {
				cursor.Set((at + 1) % len(rows))
			}
			return true
		case ui.KeyUp:
			if len(rows) > 0 {
				cursor.Set((at - 1 + len(rows)) % len(rows))
			}
			return true
		case ui.KeyEnter:
			if k.Mods == 0 && len(rows) > 0 {
				onPick(rows[at])
				return true
			}
		}
		return false
	})
	ui.Dynamic(func() {
		rows := branchSearchRows(branches, query.Get())
		at := clampInt(cursor.Get(), len(rows))
		ui.Show(func() bool { return len(rows) == 0 }, func() {
			ui.Text(func() string { return i18n.T("newsession.branchEmpty") }).Style(
				s.Padding(12, 10), s.FontSize(kit.Type(app).Meta),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}, func() {
			ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(280)).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.Gap(1)).Children(func() {
					for i, r := range rows {
						idx := i
						rr := r
						cursorRow(menuRow(app, "newsession-branch-option:"+rr, func() bool { return rr == current },
							rr, "", nil, func() { onPick(rr); cursor.Set(idx) }), cursor, idx, at)
					}
				})
			})
		})
	})
	ui.AfterFrame(func() {
		if input != nil && input.Valid() {
			input.Focus()
		}
	})
}

func branchesMenuChip(app *state.App, ns *session, repos []string) {
	open := ui.NewSignal(false)
	var anchor ui.Element
	anchor = chipButton(app, "newsession-branch", func() string {
		return i18n.T("newsession.branches")
	}, func() string { return i18n.T("newsession.branches") },
		func() bool { return open.Get() }, func() { open.Set(!open.Peek()) }, func() {
			ui.Text(func() string { return i18n.T("newsession.branches") }).Style(
				s.FontSize(kit.Type(app).Meta),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
	ui.PopoverBase(anchor, open, func(panel ui.Element) {
		panel.Style(popoverStyle(app, 292))
		view := ui.NewSignal("")
		query := ui.NewSignal("")
		var input *ui.TextInputElement
		ui.Show(func() bool { return view.Get() != "" }, func() {
			path := view.Get()
			name := repoFolder(path)
			menuBack(app, "newsession-branches-back", func() string { return name }, func() {
				view.Set("")
				query.Set("")
			})
			searchLabel := func() string { return i18n.T("newsession.branchSearch") }
			input = textField(app, query, "newsession-branch-search", searchLabel, searchLabel)
			input.OnTextKey(func(k ui.TextKey) bool {
				if input != nil && input.Composing() {
					return false
				}
				probeNow := ns.probes.Peek()[path]
				rows := filterBranches(probeNow.Branches, query.Peek())
				if k.Key == ui.KeyEnter && k.Mods == 0 && len(rows) > 0 {
					ns.setBase(path, rows[0])
					view.Set("")
					query.Set("")
					return true
				}
				return false
			})
			ui.Dynamic(func() {
				cur := ns.bases.Get()[path]
				probeNow := ns.probes.Get()[path]
				if cur == "" {
					cur = derefStr(probeNow.Current)
				}
				list := filterBranches(probeNow.Branches, query.Get())
				ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(300)).Children(func() {
					ui.Column().Style(s.Width(s.Fill), s.Gap(1)).Children(func() {
						for _, b := range list {
							branch := b
							menuRow(app, "newsession-branches-option:"+branch, func() bool { return branch == cur },
								branch, "", nil, func() {
									ns.setBase(path, branch)
									view.Set("")
									query.Set("")
								})
						}
					})
				})
			})
			ui.AfterFrame(func() {
				if input != nil && input.Valid() {
					input.Focus()
				}
			})
		}, func() {
			ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
				ui.Text(func() string { return i18n.T("newsession.branches") }).Style(
					s.Padding(6, 10, 2, 10), s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				ui.Column().Style(s.Width(s.Fill), s.Padding(0, 8, 2, 8), s.Gap(3)).Children(func() {
					ui.Text(func() string { return i18n.T("newsession.branchName") }).Style(
						s.FontSize(kit.Type(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
					textField(app, ns.branchName, "newsession-branch-name",
						func() string { return i18n.T("newsession.branchName") },
						func() string { return i18n.T("newsession.branchNamePlaceholder") })
				})
				ui.Dynamic(func() {
					basesNow := ns.bases.Get()
					probesNow := ns.probes.Get()
					ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(260)).Children(func() {
						ui.Column().Style(s.Width(s.Fill), s.Gap(1)).Children(func() {
							for i, path := range repos {
								p := path
								pname := repoFolder(path)
								probeNow := probesNow[path]
								base := basesNow[path]
								if base == "" {
									base = derefStr(probeNow.Current)
								}
								detail := base
								if i == 0 {
									detail = i18n.T("newsession.primary")
									if base != "" {
										detail += " · " + base
									}
								}
								menuRow(app, "newsession-branches-repo:"+p, nil, pname, detail, nil, func() {
									view.Set(p)
									query.Set("")
								})
							}
						})
					})
				})
			})
		})
	}, ui.Placement{Side: ui.SideTop, Align: s.Start, Offset: 8})
}

func remoteBranchChips(app *state.App, ns *session, machine string, sandbox bool) {
	pick := ns.remotePick.Get()
	remoteBase := ns.remoteBase.Get()
	worktree := ns.worktree.Get()
	var probe probeResult
	remotePlain := false
	checkoutPath := ""
	if sandbox {
		repos := ns.repoPicked.Get()
		clones := ns.toClones.Get()
		sandboxRepo := ""
		if len(repos) > 0 {
			sandboxRepo = repos[0]
		} else if len(clones) > 0 {
			sandboxRepo = clones[0]
		}
		if sandboxRepo == "" {
			return
		}
		pick = remotePickState{Set: true, Ref: sandboxRepo, Clone: true}
	} else {
		if !pick.Set {
			return
		}
		list := ns.repoLists.Get()[machine]
		path := remoteCheckout(pick, list.Repos)
		if path != "" {
			probe = ns.probes.Get()[machine+"\x00"+path]
			remotePlain = probe.Git != nil && !*probe.Git
		}
		engineThere := ns.engineThere.Get()
		if !engineThere {
			checkoutPath = path
		}
	}
	stateName := "on"
	if remotePlain {
		stateName = "plain"
	} else if checkoutPath == "" {
		stateName = "required"
	} else if !worktree {
		stateName = "off"
	}
	on := func() bool { return stateName == "on" || stateName == "required" }
	disabled := func() bool { return stateName == "required" || stateName == "plain" }
	title := func() string {
		switch stateName {
		case "plain":
			return i18n.T("newsession.worktreeNoGit")
		case "required":
			return i18n.T("newsession.worktreeRemoteRequired")
		case "off":
			return i18n.T("newsession.worktreeOff")
		default:
			return i18n.T("newsession.worktreeOn")
		}
	}
	worktreeToggle(app, ns, on, disabled, title, func() { toggleWorktree(ns) })
	if stateName != "on" && stateName != "required" {
		return
	}
	label := remoteBase
	if label == "" {
		label = i18n.T("newsession.branch")
	}
	open := ui.NewSignal(false)
	var anchor ui.Element
	anchor = chipButton(app, "newsession-branch", func() string { return label },
		func() string { return i18n.T("newsession.branch") },
		func() bool { return open.Get() }, func() { open.Set(!open.Peek()) }, func() {
			ui.Text(func() string {
				if remoteBase == "" {
					return i18n.T("newsession.branch")
				}
				return remoteBase
			}).Style(chipTextStyle(app, func() bool { return open.Get() }), s.MaxWidth(220))
		})
	ui.PopoverBase(anchor, open, func(panel ui.Element) {
		panel.Style(popoverStyle(app, 276))
		query := ui.NewSignal("")
		cursor := ui.NewSignal(0)
		var input *ui.TextInputElement
		refLabel := func() string { return i18n.T("newsession.branchTypeRef") }
		input = textField(app, query, "newsession-branch-search", refLabel, refLabel)
		input.OnTextKey(func(k ui.TextKey) bool {
			if input != nil && input.Composing() {
				return false
			}
			typed := strings.TrimSpace(query.Peek())
			rows := []string{""}
			if typed != "" {
				rows = append(rows, typed)
			}
			at := clampInt(cursor.Peek(), len(rows))
			switch k.Key {
			case ui.KeyDown:
				if len(rows) > 0 {
					cursor.Set((at + 1) % len(rows))
				}
				return true
			case ui.KeyUp:
				if len(rows) > 0 {
					cursor.Set((at - 1 + len(rows)) % len(rows))
				}
				return true
			case ui.KeyEnter:
				if k.Mods == 0 && len(rows) > 0 {
					ns.remoteBase.Set(rows[at])
					open.Set(false)
					return true
				}
			}
			return false
		})
		ui.Dynamic(func() {
			typed := strings.TrimSpace(query.Get())
			rows := []string{""}
			if typed != "" {
				rows = append(rows, typed)
			}
			at := clampInt(cursor.Get(), len(rows))
			ui.Column().Style(s.Width(s.Fill), s.Gap(1)).Children(func() {
				for i, ref := range rows {
					idx := i
					r := ref
					text := i18n.T("newsession.branchRemoteDefault")
					if i > 0 {
						text = r
					}
					cursorRow(menuRow(app, "newsession-branch-option:"+r, func() bool { return r == remoteBase }, text, "", nil, func() {
						ns.remoteBase.Set(r)
						open.Set(false)
					}), cursor, idx, at)
				}
			})
		})
		ui.AfterFrame(func() {
			if input != nil && input.Valid() {
				input.Focus()
			}
		})
	}, ui.Placement{Side: ui.SideTop, Align: s.Start, Offset: 8})
}
