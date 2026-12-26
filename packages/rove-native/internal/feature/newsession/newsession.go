package newsession

import (
	"maps"
	"os"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

const (
	formWidth       = 748
	celestialWidth  = 384
	celestialHeight = 240
)

func Register(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID:    "new-session",
		Title: func() string { return i18n.T("newsession.pageTitle") },
		Icon:  "add",
		View:  View,
	})
	r.AddCommand(feature.Command{
		ID:       "newsession.open",
		Title:    func() string { return i18n.T("newsession.pageTitle") },
		Keywords: "new session compose",
		Bindings: []string{"chat.tab.new", "task.new.global", "task.new"},
		Run:      func(app *state.App) { app.Page.Set("new-session") },
	})
}

func (s *session) applySeed(seed state.NewSessionSeed) {
	if seed.Empty() {
		return
	}
	if seed.ForkOf != "" {
		s.forkOf.Set(seed.ForkOf)
		s.runAgain.Set("")
		if row, ok := taskByID(s.app, seed.ForkOf); ok {
			if seed.Repo == "" {
				seed.Repo = row.Repo
			}
			if seed.BaseBranch == "" && row.Branch != "" {
				seed.BaseBranch = row.Branch
			}
		}
		if seed.Worktree == nil {
			worktree := true
			seed.Worktree = &worktree
		}
	}
	if seed.RunAgain != "" {
		s.runAgain.Set(seed.RunAgain)
		s.forkOf.Set("")
	}
	if seed.ForkOf != "" || seed.RunAgain != "" {
		count := seed.Count
		if count < 1 {
			count = 1
		}
		s.runCount.Set(count)
	} else {
		s.forkOf.Set("")
		s.runAgain.Set("")
		s.runCount.Set(1)
		s.rerun.Set(rerunBrief{})
	}
	if seed.Prompt != "" {
		s.prompt.Set(seed.Prompt)
	}
	if seed.Worktree != nil {
		s.worktree.Set(*seed.Worktree)
	}
	s.ungrouped.Set(seed.Ungrouped)
	if seed.Machine != "" {
		s.machine.Set(seed.Machine)
		s.sandbox.Set(false)
	}
	if seed.Engine != "" {
		s.enginePicked.Set(seed.Engine)
	}
	if seed.Ungrouped {
		s.repoPicked.Set(nil)
		s.toClones.Set(nil)
	} else if seed.Repo != "" {
		s.repoPicked.Set([]string{seed.Repo})
		s.toClones.Set(nil)
		if seed.BaseBranch != "" {
			next := maps.Clone(s.bases.Peek())
			if next == nil {
				next = map[string]string{}
			}
			next[seed.Repo] = seed.BaseBranch
			s.bases.Set(next)
		}
		s.probeRepos([]string{seed.Repo})
	}
	if seed.RunAgain != "" && (seed.Prompt == "" || seed.Repo == "") {
		s.loadRerun(seed.RunAgain)
	}
	s.save()
	if s.app != nil {
		s.app.NewSessionSeed.Set(state.NewSessionSeed{})
	}
}

func taskByID(app *state.App, id string) (bridge.TaskRow, bool) {
	for _, row := range app.Tasks.Peek() {
		if row.ID == id {
			return row, true
		}
	}
	return bridge.TaskRow{}, false
}

func (s *session) loadRerun(id string) {
	go func() {
		var reply struct {
			Task rerunBrief `json:"task"`
		}
		err := s.req("task.get", map[string]any{"taskId": id, "rerun": true}, &reply)
		s.dispatch(func() {
			if s.runAgain.Peek() != id {
				return
			}
			if err != nil {
				s.errMsg.Set(startErrorText(err))
				return
			}
			s.rerun.Set(reply.Task)
			if reply.Task.Prompt != "" && s.prompt.Peek() == "" {
				s.prompt.Set(reply.Task.Prompt)
			}
			if reply.Task.Repo != "" && len(s.repoPicked.Peek()) == 0 {
				s.repoPicked.Set([]string{reply.Task.Repo})
				s.ungrouped.Set(false)
				if reply.Task.BaseRef != "" {
					next := maps.Clone(s.bases.Peek())
					if next == nil {
						next = map[string]string{}
					}
					next[reply.Task.Repo] = reply.Task.BaseRef
					s.bases.Set(next)
				}
				s.probeRepos([]string{reply.Task.Repo})
			}
			if reply.Task.Engine != "" && s.enginePicked.Peek() == "" {
				s.enginePicked.Set(reply.Task.Engine)
			}
			s.save()
		})
	}()
}

func View(app *state.App, _ *feature.Registry) {
	ns := stateOf(app)
	c := ui.Current()
	ns.ctx = c
	app.Attach(c)
	ui.OnCleanup(func() {
		if ns.ctx == c {
			ns.ctx = nil
		}
		ns.flushSave()
	})
	ui.Watch(app.Page.Get, func(id, _ string) {
		if id == "new-session" {
			ns.onShown()
		}
	})
	ui.Watch(app.NewSessionSeed.Get, func(seed state.NewSessionSeed, _ state.NewSessionSeed) {
		if seed.Empty() {
			return
		}
		ui.AfterFrame(func() {
			if app.Page.Peek() == "new-session" {
				ns.applySeed(seed)
			}
		})
	})
	ui.WatchFunc(app.Tasks.Get, func(rows []bridge.TaskRow, _ []bridge.TaskRow) {
		if len(ns.pendingSelect) == 0 {
			return
		}
		if id := firstListed(rows, ns.pendingSelect); id != "" {
			ns.pendingSelect = nil
			ns.opening.Set(false)
			app.Select(id)
		}
	}, nil)
	ui.Effect(func() {
		ns.syncGen.Get()
		machine := ns.machine.Get()
		ns.ensureRemoteMachine(machine)
		repos := ns.repoPicked.Get()
		ns.probeRepos(repos)
		lists := ns.repoLists.Get()
		if machine != "" {
			path := remoteCheckout(ns.remotePick.Get(), lists[machine].Repos)
			if path != "" {
				ns.probeRemote(machine, path)
			}
		}
	})
	ui.Box().Style(
		s.Width(s.Fill), s.Height(s.Fill),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).OverlayShortcut(0, ui.KeyEscape, func() {
		if ns.busyFlag || ns.uncertain {
			return
		}
		if strings.TrimSpace(ns.prompt.Peek()) != "" || len(ns.attachments.Peek()) > 0 {
			return
		}
		if app.Page.Peek() != "" {
			app.Page.Set("")
		}
	}).OnFileDrop(func(files []string) {
		if ns.busyFlag {
			return
		}
		for _, path := range files {
			if info, err := os.Stat(path); err == nil && info.IsDir() {
				ns.takeFolder(path)
				return
			}
		}
	}).Children(func() {
		ui.Show(func() bool { return ns.preparing.Get() || ns.opening.Get() }, func() {
			preparingView(app, ns)
		}, func() {
			formView(app, ns)
		})
	})
	ui.AfterFrame(func() {
		if !ns.busyFlag && ns.editor != nil && ns.editor.Valid() {
			ns.editor.Focus()
		}
	})
}

func formView(app *state.App, ns *session) {
	ui.ScrollView().Style(s.Grow(1), s.Width(s.Fill), s.Height(s.Fill)).Children(func() {
		ui.Column().Style(
			s.Width(s.Fill), s.MinHeight(s.Fill), s.Padding(16, 16, 16, 16), s.Align(s.Center),
		).Children(func() {
			hero(app, ns)
			ui.Column().Style(
				s.Width(s.Fill), s.MaxWidth(formWidth), s.Gap(8),
			).Busy(func() bool { return ns.busy.Get() }).
				IgnoreInput(func() bool { return ns.busy.Get() }).
				Children(func() {
					ui.Show(func() bool { return ns.forkOf.Get() != "" || ns.runAgain.Get() != "" }, func() {
						ui.Row().Style(s.Width(s.Fill)).Children(func() {
							ui.Box().Style(s.Grow(1))
							cancel := ui.Button(func() string { return i18n.T("newsession.cancel") }).
								Key("newsession-cancel-action").OnClick(func() { ns.cancelAction(app) })
							cancel.Style(
								s.FontSize(typeScale(app).Meta), s.Height(30), s.Padding(0, 12), s.Radius(8),
							)
						})
					}, func() {})
					ui.Show(func() bool { return composerNoteVisible(app, ns) }, func() {
						composerNote(app, ns)
					}, func() {})
					advancedRow(app, ns)
					composerCardView(app, ns)
					ui.Row().Style(
						s.Width(s.Fill), s.Gap(4), s.Align(s.Center), s.Wrap(true),
					).Children(func() {
						repoChip(app, ns)
						branchChips(app, ns)
						ui.Box().Style(s.Grow(1))
						engineChip(app, ns)
					})
				})
		})

	})
}

func hero(app *state.App, ns *session) {
	ui.Column().Style(
		s.Width(s.Fill), s.Grow(1), s.Align(s.Center), s.Justify(s.Center), s.Gap(8),
	).Children(func() {
		heroPlate(app)
		title := func() string {
			if ns.forkOf.Get() != "" {
				return i18n.T("newsession.forkTitle")
			}
			if ns.runAgain.Get() != "" {
				return i18n.T("newsession.runAgainTitle")
			}
			return i18n.T("newsession.pageTitle")
		}
		ui.Text(title).
			Role(ui.RoleHeading).Level(1).
			Style(
				s.FontSize(typeScale(app).Title), s.FontWeight(s.Semibold), s.TextAlign(s.Center),
				s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
			)
		ui.Text(func() string { return i18n.T("newsession.tagline") }).Style(
			s.FontSize(typeScale(app).Meta), s.TextAlign(s.Center),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	})
}

func heroPlate(app *state.App) {
	ui.Box().Style(s.Width(celestialWidth), s.Height(celestialHeight), s.MarginBottom(12), s.MaxWidth(s.Percent(100))).Draw(func(p *ui.Painter, r ui.Rect) {
		pal := app.Palette.Peek()
		colors := [5]s.Color{s.Transparent, pal.Subtle, pal.Muted, pal.Ink, pal.Accent}
		cellW := r.W / celestialCols
		cellH := r.H / celestialRows
		dotW := cellW * 2 / 3
		dotH := cellH * 2 / 3
		for row := 0; row < celestialRows; row++ {
			base := row * celestialCols
			for col := 0; col < celestialCols; col++ {
				ink := celestialGrid[base+col]
				if ink == celestialNone {
					continue
				}
				p.Fill(ui.Rect{
					X: r.X + float32(col)*cellW,
					Y: r.Y + float32(row)*cellH,
					W: dotW, H: dotH,
				}, colors[ink], 0)
			}
		}
	})
}

func preparingView(app *state.App, ns *session) {
	ui.Column().Style(
		s.Grow(1), s.Width(s.Fill), s.Height(s.Fill),
		s.Align(s.Center), s.Justify(s.Center), s.Padding(24),
	).Children(func() {
		ui.Column().Style(
			s.MaxWidth(formWidth), s.Align(s.Start), s.Gap(12),
		).Children(func() {
			ui.Show(func() bool { return strings.TrimSpace(ns.prompt.Get()) != "" && !ns.opening.Get() }, func() {
				ui.Text(func() string { return firstLine(ns.prompt.Get(), 120) }).Style(
					s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.MaxWidth(formWidth),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			}, func() {})
			ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Text(func() string {
					if ns.opening.Get() {
						return i18n.T("newsession.opening")
					}
					return i18n.T("newsession.preparing")
				}).Style(
					s.FontSize(typeScale(app).Meta),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
				ui.Spinner().Style(s.Width(14), s.Height(14))
			})
		})
	})
}

func firstLine(text string, limit int) string {
	text = strings.TrimSpace(text)
	for _, line := range strings.Split(text, "\n") {
		line = strings.TrimSpace(line)
		if line != "" {
			runes := []rune(line)
			if len(runes) > limit {
				return string(runes[:limit]) + "…"
			}
			return line
		}
	}
	return ""
}
