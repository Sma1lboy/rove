package newsession

import (
	"os"
	"rove-native/internal/kit"
	"strings"
	"unicode"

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
		Bindings: []string{"chat.tab.new", "task.new"},
		Run:      func(app *state.App) { app.Page.Set("new-session") },
	})
	r.AddCommand(feature.Command{
		ID:       "newsession.newGlobal",
		Title:    func() string { return i18n.T("newsession.pageTitle") },
		Keywords: "new session compose",
		Bindings: []string{"task.new.global"},
		Run:      func(app *state.App) { app.Page.Set("new-session") },
	})
}

func (s *session) applySeed(seed state.NewSessionSeed) {
	if seed.Empty() {
		return
	}
	if typed := strings.TrimRightFunc(s.prompt.Peek(), unicode.IsSpace); seed.Prompt != "" && !strings.Contains(typed, seed.Prompt) {
		if typed != "" {
			typed += "\n\n"
		}
		s.prompt.Set(typed + seed.Prompt)
	}
	if seed.Worktree != nil {
		s.worktree.Set(*seed.Worktree)
	}
	s.ungrouped.Set(seed.Ungrouped)
	if seed.Machine != "" || seed.Repo != "" || seed.Ungrouped {
		s.machine.Set(seed.Machine)
		s.carryFrom, s.carryRef = "", ""
		s.seedMachine, s.seedRepo = "", ""
		s.remotePick.Set(remotePickState{})
	}
	if seed.Machine != "" {
		s.sandbox.Set(false)
		s.autoMachine.Set(false)
		s.seedMachine, s.seedRepo = seed.Machine, seed.Repo
		s.applySeedPick()
	}
	if seed.Engine != "" {
		s.enginePicked.Set(seed.Engine)
	}
	if seed.Ungrouped {
		s.repoPicked.Set(nil)
		s.toClones.Set(nil)
	} else if repo := s.seedStartRepo(seed); repo != "" {
		s.repoPicked.Set([]string{repo})
		s.toClones.Set(nil)
		if seed.BaseBranch != "" {
			s.setBase(repo, seed.BaseBranch)
		}
		s.probeRepos([]string{repo})
	}
	s.save()
	if s.app != nil {
		s.app.NewSessionSeed.Set(state.NewSessionSeed{})
	}
}

func (s *session) seedStartRepo(seed state.NewSessionSeed) string {
	if seed.Machine != "" {
		return ""
	}
	if seed.Repo != "" || s.app == nil {
		return seed.Repo
	}
	selected := s.app.Selected.Peek()
	for _, row := range s.app.Tasks.Peek() {
		if row.ID == selected && !row.InboxBot {
			return row.Repo
		}
	}
	if saved := s.reposSaved.Peek(); len(saved) > 0 {
		return saved[0]
	}
	return ""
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
}

func formView(app *state.App, ns *session) {
	ui.ScrollView().Style(s.Grow(1), s.Width(s.Fill), s.Height(s.Fill)).Children(func() {
		ui.Column().Style(
			s.Width(s.Fill), s.MinHeight(s.Fill), s.Padding(16, 16, 16, 16), s.Align(s.Center),
		).Children(func() {
			hero(app)
			ui.Column().Style(
				s.Width(s.Fill), s.MaxWidth(formWidth), s.Gap(8),
			).Busy(func() bool { return ns.busy.Get() }).
				IgnoreInput(func() bool { return ns.busy.Get() }).
				Children(func() {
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

func hero(app *state.App) {
	ui.Column().Style(
		s.Width(s.Fill), s.Grow(1), s.Align(s.Center), s.Justify(s.Center), s.Gap(8),
	).Children(func() {
		heroPlate(app)
		ui.Text(func() string { return i18n.T("newsession.pageTitle") }).
			Role(ui.RoleHeading).Level(1).
			Style(
				s.FontSize(kit.Type(app).Title), s.FontWeight(s.Semibold), s.TextAlign(s.Center),
				s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
			)
		ui.Text(func() string { return i18n.T("newsession.tagline") }).Style(
			s.FontSize(kit.Type(app).Meta), s.TextAlign(s.Center),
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
					s.FontSize(kit.Type(app).Meta), s.SingleLine(true), s.MaxWidth(formWidth),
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
					s.FontSize(kit.Type(app).Meta),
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
