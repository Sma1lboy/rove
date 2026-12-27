package newsession

import (
	"maps"
	"rove-native/internal/feature/composer"
	"rove-native/internal/kit"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func branchChips(app *state.App, ns *session) {
	ui.Show(func() bool { return !ns.ungrouped.Get() }, func() {
		ui.Dynamic(func() {
			machine := ns.machine.Get()
			sandbox := ns.sandbox.Get()
			if machine != "" || sandbox {
				remoteBranchChips(app, ns, machine, sandbox)
				return
			}
			localBranchChips(app, ns)
		})
	}, func() {})
}

func worktreeToggle(app *state.App, ns *session, on func() bool, disabled func() bool, title func() string, onClick func()) {
	btn := ui.Row().Key("newsession-worktree").Label(func() string { return i18n.T("newsession.worktree") }).
		Tooltip(title)
	hovered := ui.NewSignal(false)
	btn.OnHover(hovered.Set)
	composer.BoxButton(btn, func() {
		if disabled != nil && disabled() {
			return
		}
		onClick()
	})
	if disabled != nil {
		btn.Disabled(disabled)
	}
	btn.Style(
		s.Height(28), s.Padding(0, 12), s.Radius(8), s.Gap(4), s.Align(s.Center),
		s.BorderWidth(0), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if on != nil && on() {
				return p.AccentSoft
			}
			if hovered.Get() {
				return p.Hover
			}
			return s.Transparent
		}),
		s.Disabled(s.Opacity(0.45), s.Cursor(s.CursorDefault)),
	).Children(func() {
		icon("git-branch").Style(
			s.Width(14), s.Height(14),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if on != nil && on() {
					return p.Accent
				}
				return p.Muted
			}),
		)
		ui.Text(func() string { return i18n.T("newsession.worktree") }).Style(
			s.FontSize(kit.Type(app).Meta), s.SingleLine(true),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if on != nil && on() {
					return p.Accent
				}
				return p.Muted
			}),
		)
	})
}

func toggleWorktree(ns *session) {
	ns.worktree.Set(!ns.worktree.Peek())
	ns.save()
}

func localPlain(ns *session, repos []string) bool {
	probes := ns.probes.Get()
	for _, path := range repos {
		if probe, ok := probes[path]; ok && plainGit(probe) {
			return true
		}
	}
	return false
}

func localBranchChips(app *state.App, ns *session) {
	repos := ns.repoPicked.Get()
	clones := ns.toClones.Get()
	worktree := ns.worktree.Get()
	bases := ns.bases.Get()
	probes := ns.probes.Get()
	plain := localPlain(ns, repos)
	pickedCount := len(repos) + len(clones)
	inPlace := startsInPlace(worktree, plain, pickedCount)
	multi := pickedCount > 1
	worktreeOn := func() bool { return !inPlace }
	worktreeDisabled := func() bool { return multi || plain }
	worktreeTitle := func() string {
		if plain {
			return i18n.T("newsession.worktreeNoGit")
		}
		if multi {
			return i18n.T("newsession.worktreeMulti")
		}
		if inPlace {
			return i18n.T("newsession.worktreeOff")
		}
		return i18n.T("newsession.worktreeOn")
	}
	worktreeToggle(app, ns, worktreeOn, worktreeDisabled, worktreeTitle, func() { toggleWorktree(ns) })
	if len(repos) > 1 {
		branchesMenuChip(app, ns, repos)
		return
	}
	if len(repos) == 0 || inPlace {
		return
	}
	primary := repos[0]
	probe := probes[primary]
	label := bases[primary]
	if label == "" {
		label = derefStr(probe.Current)
	}
	if !probe.OK || label == "" {
		return
	}
	branchPickerChip(app, ns, "newsession-branch", label, probe.Branches, label, func(name string) {
		ns.setBase(primary, name)
	})
}

func (ns *session) setBase(path, ref string) {
	next := maps.Clone(ns.bases.Peek())
	if next == nil {
		next = map[string]string{}
	}
	next[path] = ref
	ns.bases.Set(next)
}
