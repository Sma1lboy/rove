package newsession

import (
	"rove-native/internal/kit"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func engineMenuContext(ns *session) (rows []engineRow, missing map[string]bool, engineID string, remote bool, shellOn bool, compareOn bool, pickIDs []string) {
	rows, missing, engineID, remote = ns.shownEnginesState()
	if !remote {
		rows = append(slicesClone(rows), engineRow{ID: shellEngine, Name: i18n.T("newsession.shell")})
	}
	shellOn = !remote && ns.shellOn.Get()
	compareAvailable := ns.compareAvailable()
	compareOn = ns.compareOn.Get() && compareAvailable && !shellOn
	if compareOn {
		pickIDs = slicesClone(ns.compareIDs.Get())
		if len(pickIDs) == 0 && engineID != "" {
			pickIDs = []string{engineID}
		}
	} else if engineID != "" {
		pickIDs = []string{engineID}
	}
	return
}

func (s *session) compareAvailable() bool {
	if s.machine.Get() != "" || s.ungrouped.Get() || s.shellOn.Get() {
		return false
	}
	repos := s.repoPicked.Get()
	clones := s.toClones.Get()
	probes := s.probes.Get()
	plain := false
	for _, path := range repos {
		if probe, ok := probes[path]; ok && plainGit(probe) {
			plain = true
		}
	}
	return !startsInPlace(s.worktree.Get(), plain, len(repos)+len(clones))
}

func engineMark(app *state.App, e *engineRow) ui.Element {
	if e != nil && e.Img != nil {
		src := e.Img
		return ui.Image(func() ui.ImageSource { return src }).Fit(ui.Contain).Style(
			s.Width(16), s.Height(16), s.NoShrink(true),
		)
	}
	if e != nil && e.SVG != nil {
		return ui.Image(e.SVG).Fit(ui.Contain).Style(
			s.Width(16), s.Height(16), s.NoShrink(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	}
	name := ""
	if e != nil {
		name = e.Name
		if name == "" {
			name = e.ID
		}
	}
	letter := "?"
	for _, r := range name {
		letter = strings.ToUpper(string(r))
		break
	}
	return ui.Box().Style(
		s.Width(16), s.Height(16), s.Radius(4), s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().Accent }),
		s.Align(s.Center), s.Justify(s.Center),
	).Children(func() {
		ui.Text(letter).Style(
			s.Font("monospace"), s.FontWeight(s.Bold), s.FontSize(func() float32 { return kit.Type(app).Meta() * 0.72 }),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	})
}

func engineSetPinsLabel(engine *engineRow, set engineSet) string {
	parts := []string{}
	if set.Model != "" {
		parts = append(parts, modelLabel(engine, set.Model))
	}
	if set.Effort != "" {
		parts = append(parts, set.Effort)
	}
	if len(parts) == 0 {
		return i18n.T("newsession.default")
	}
	return strings.Join(parts, " · ")
}

func engineChip(app *state.App, ns *session) {
	open := ui.NewSignal(false)
	active := func() bool { return open.Get() }
	label := func() string {
		rows, _, engineID, _, shellOn, compareOn, pickIDs := engineMenuContext(ns)
		if shellOn {
			return i18n.T("newsession.shell")
		}
		if compareOn {
			names := make([]string, 0, len(pickIDs))
			for _, id := range pickIDs {
				name := id
				if e := findEngine(rows, id); e != nil && e.Name != "" {
					name = e.Name
				}
				names = append(names, name)
			}
			if len(names) > 0 {
				return engineChipLabel(names)
			}
		}
		engine := findEngine(rows, engineID)
		if engine == nil && engineID == "" {
			return i18n.T("newsession.choose")
		}
		set := ns.engineSetOf(engineID)
		name := setLabel(engine, engineSet{Engine: engineID, Model: set.Model}, engineID)
		if set.Effort != "" {
			name += " · " + set.Effort
		}
		return name
	}
	var anchor ui.Element
	anchor = chipButton(app, "newsession-engine-chip", label, func() string {
		return i18n.T("newsession.enginePickTitle") + ": " + label()
	}, active, func() { open.Set(!open.Peek()) }, func() {
		ui.Dynamic(func() {
			rows, _, engineID, _, shellOn, _, _ := engineMenuContext(ns)
			if !shellOn {
				if engine := findEngine(rows, engineID); engine != nil && engine.ID != shellEngine {
					engineMark(app, engine)
				}
			}
		})
		ui.Text(func() string { return label() }).Style(
			s.FontSize(kit.Type(app).Meta), s.SingleLine(true), s.MaxWidth(260),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if active() {
					return p.Ink
				}
				return p.Muted
			}),
		)
	})
	ui.PopoverBase(anchor, open, func(panel ui.Element) {
		panel.Style(popoverStyle(app, 344))
		engineMenu(app, ns, func() { open.Set(false) })
	}, ui.Placement{Side: ui.SideTop, Align: s.End, Offset: 8})
}

func (ns *session) pickEngineMenu(id string) {
	if id == shellEngine {
		ns.shellOn.Set(true)
		return
	}
	ns.shellOn.Set(false)
	ns.enginePicked.Set(id)
}

func (ns *session) toggleCompare(on bool) {
	if on {
		_, _, engineID, _, _, compareOn, _ := engineMenuContext(ns)
		if compareOn {
			return
		}
		var ids []string
		if engineID != "" {
			ids = []string{engineID}
		}
		ns.compareIDs.Set(ids)
		ns.compareOn.Set(true)
		return
	}
	ns.compareOn.Set(false)
}

func (ns *session) toggleCompareEngine(id string) {
	_, _, engineID, _, _, compareOn, pickIDs := engineMenuContext(ns)
	ids := pickIDs
	if !compareOn {
		ids = nil
		if engineID != "" {
			ids = []string{engineID}
		}
	}
	next := toggleEngine(ids, id)
	ns.compareIDs.Set(next)
	if len(next) > 0 && next[0] != engineID {
		ns.enginePicked.Set(next[0])
	}
}
