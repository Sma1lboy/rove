package bots

import (
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/feature"
	"rove-native/internal/feature/routines"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const pnRoutinesPoll = 15 * time.Second

func botPanelView(app *state.App, _ *feature.Registry) {
	m := modelFor(app)
	p := panelFor(m)
	if c := ui.Current(); c != nil {
		p.ctx = c
		m.ctx = c
	}
	if !m.Loaded.Peek() {
		go m.refresh()
	}
	ui.DynamicOn(func() string {
		m.Payload.Get()
		return p.panelBotID(app.Selected.Get())
	}, func(id string) {
		if id == "" {
			return
		}
		pnMount(app, p, id)
		pnBody(app, p, id)
	})
	pnHandoffDialog(app, p)
	ui.Show(func() bool { return app.Page.Get() != "routines" }, func() {
		routines.Composer(app, func() {
			if id := p.panelBotID(app.Selected.Peek()); id != "" {
				p.loadRoutines(id)
			}
		})
	})
}

func pnMount(app *state.App, p *panelState, id string) {
	p.loadAll(id, "")
	p.enterDocs(id)
	c := ui.Current()
	if c != nil {
		var cancel func()
		var tick func()
		tick = func() {
			p.loadRoutines(id)
			cancel = c.After(pnRoutinesPoll, tick)
		}
		cancel = c.After(pnRoutinesPoll, tick)
		ui.OnCleanup(func() { cancel() })
	}
	off := app.Client.On("live.update", p.onLive(app, id))
	ui.OnCleanup(off)
	ui.Watch(func() state.ConnStatus { return app.Conn.Get().Status }, func(v, prev state.ConnStatus) {
		if v == state.Open && prev != state.Open {
			p.loadAll(id, "")
		}
	})
	ui.Watch(func() string { return p.turnKind(id) }, func(string, string) { p.loadContext(id) })
	ui.Watch(func() bool { p.rev.Get(); return p.working(id) }, func(working, _ bool) {
		if !working {
			p.loadRoutines(id)
			p.reloadDocs(id)
		}
	})
}

func pnBody(app *state.App, p *panelState, id string) {
	ui.ScrollView().Style(s.Width(s.Fill), s.Grow(1), s.MinHeight(0)).Key("botpanel:" + id).Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.PaddingBottom(16)).Children(func() {
			pnHero(app, p, id)
			pnNeeds(app, p, id)
			pnWorking(app, p, id)
			pnRoutinesSection(app, p, id)
			pnContextSection(app, p, id)
			pnConnectors(app, p, id)
			pnFilesSection(app, p, id)
		})
	})
}

func pnHero(app *state.App, p *panelState, id string) {
	sz := kit.Type(app)
	m := p.m
	ui.Row().Style(
		s.Width(s.Fill), s.Padding(16), s.Gap(12), s.Align(s.Center), s.NoShrink(true),
		s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		ui.DynamicOn(func() string {
			m.LookRev.Get()
			m.Payload.Get()
			t, _ := p.botTask(id)
			return p.key(t.RowStatus, t.Status, t.BotSaid)
		}, func(string) {
			t, ok := p.botTask(id)
			if ok {
				pnPat(app, m, t)
			}
		})
		ui.Column().Style(s.Grow(1), s.MinWidth(0)).Children(func() {
			ui.Text(func() string {
				m.Payload.Get()
				t, _ := p.botTask(id)
				return t.Name()
			}).Style(s.FontSize(sz.Display), s.FontWeight(s.Semibold), s.SingleLine(true), s.MinWidth(0),
				s.TextColor(pnColor(app, pnInk)))
			ui.DynamicOn(func() string {
				m.Payload.Get()
				t, _ := p.botTask(id)
				asks := m.asksOf(t)
				state, label := pnStateLabel(t, asks, p.live[id])
				return p.key(state, label)
			}, func(string) {
				t, _ := p.botTask(id)
				st, label := pnStateLabel(t, m.asksOf(t), p.live[id])
				if label == "" {
					return
				}
				ui.Row().Style(s.Gap(4), s.Align(s.Center)).Children(func() {
					if st == ActionWorking || st == ActionWaiting {
						pnGlyph(app, t.RowStatus, 14)
					}
					pnLine(app, label, sz.Meta, pnMuted)
				})
			})
			ui.DynamicOn(func() string {
				m.Payload.Get()
				return p.key(p.runtimeSummary(id))
			}, func(string) {
				summary, engine := p.runtimeSummary(id)
				if summary == "" {
					return
				}
				ui.Row().Style(s.Gap(4), s.Align(s.Center), s.MinWidth(0), s.PaddingTop(2)).Children(func() {
					if engine != nil {
						kit.EngineMark(app, pnIcon(engine), engine.Name, engine.ID, 14)
					} else {
						ui.Icon(pnCPU).Style(s.Width(14), s.Height(14), s.NoShrink(true), s.TextColor(pnColor(app, pnSubtle)))
					}
					pnLine(app, summary, sz.Meta, pnSubtle).Tooltip(summary)
				})
			})
		})
	})
}

func pnStateLabel(t Task, asks int, live liveSnapshot) (Action, string) {
	kind := t.RowStatus
	compacting := live.Compacting && (kind == nil || kind.Kind != "needs-input")
	if compacting {
		kind = &Status{Kind: "running"}
	}
	action := botAction(kind, asks)
	if action == ActionDone || (action == ActionWorking && t.BotSaid != nil && t.BotSaid.Quiet && !live.Compacting) {
		action = ActionIdle
	}
	if action == ActionWorking || action == ActionWaiting {
		return action, i18n.T("bots." + string(action))
	}
	return action, botStateLabel(t, asks)
}

func pnPat(app *state.App, m *Model, t Task) {
	if _, ok := m.avatarImage(t.ID, poseKey(botPose(t, m.asksOf(t)))); ok {
		botAvatar(app, m, t, 64, true)
		return
	}
	avatar.Pat(app.Palette.Peek(), botAvatarProps(app, m, t, 64, true))
}
