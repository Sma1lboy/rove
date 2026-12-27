package bots

import (
	"fmt"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type pnPins struct{ engine, model, effort string }

type pnConv struct {
	bring   *ui.Signal[bool]
	pins    *ui.Signal[*pnPins]
	sending *ui.Signal[bool]
	err     *ui.Signal[string]
	created string
}

func (p *panelState) convFor(botID string) *pnConv {
	c := p.conv[botID]
	if c == nil {
		c = &pnConv{bring: ui.NewSignal(false), pins: ui.NewSignal[*pnPins](nil), sending: ui.NewSignal(false), err: ui.NewSignal("")}
		p.conv[botID] = c
	}
	return c
}

func newConvTarget(m *Model) string {
	if !m.NewConvOpen.Get() {
		return ""
	}
	return m.Selected.Get()
}

func openNewConversation(app *state.App, m *Model, botID string) {
	m.NewForm.Set(false)
	m.GroupFormOpen.Set(false)
	m.GroupID.Set("")
	app.Select(botID)
	m.Selected.Set(botID)
	m.NewConvOpen.Set(true)
	app.Page.Set("bots")
}

func newConversationView(app *state.App, m *Model, botID string) {
	p := panelFor(m)
	if c := ui.Current(); c != nil {
		p.ctx = c
		m.ctx = c
	}
	sz := kit.Type(app)
	b := p.bot(botID)
	pnLoad(p, &p.engines, "engines.list", map[string]any{"all": true}, nil)
	pnLoad(p, &b.tabs, "tasks.tabs", map[string]any{"taskIds": []string{botID}}, func() { p.loadRuntime(botID) })
	go m.ensureEngines()
	ui.Column().Style(s.Width(s.Fill), s.Height(s.Fill), s.Align(s.Center)).Key("botpanel-new-conversation").Children(func() {
		ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Gap(8), s.Padding(0, 24), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
			ui.DynamicOn(func() string {
				m.Payload.Get()
				m.LookRev.Get()
				t, _ := p.botTask(botID)
				return t.Repo + t.ID + fmt.Sprint(m.LookRev.Peek())
			}, func(string) {
				t, ok := p.botTask(botID)
				if !ok {
					return
				}
				pnIdleAvatar(app, m, t.ID, t.Repo)
			})
			ui.Text(func() string {
				m.Payload.Get()
				t, _ := p.botTask(botID)
				return fmt.Sprintf(i18n.T("botpanel.conversationHello"), t.Name())
			}).Style(s.FontSize(sz.Display), s.FontWeight(s.Semibold), s.TextAlign(s.Center), s.Wrap(true), s.TextColor(pnColor(app, pnInk)))
			ui.Text(func() string { return i18n.T("botpanel.conversationNote") }).Style(
				s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.MaxWidth(448), s.Wrap(true), s.TextAlign(s.Center), s.TextColor(pnColor(app, pnMuted)))
		})
		ui.Column().Style(s.Width(s.Fill), s.MaxWidth(784), s.Padding(0, 16, 16, 16), s.Gap(4), s.NoShrink(true)).Children(func() {
			pnConvComposer(app, p, botID)
		})
	})
}

func pnConvComposer(app *state.App, p *panelState, botID string) {
	sz := kit.Type(app)
	m := p.m
	c := p.convFor(botID)
	draft := m.draft("newconv/" + botID)
	send := func() { p.sendFirst(app, botID) }
	ui.Show(func() bool { return c.err.Get() != "" }, func() {
		ui.Text(func() string { return c.err.Get() }).Style(s.FontSize(sz.Meta), s.Wrap(true), s.Padding(0, 4), s.TextColor(pnColor(app, pnError))).Role(ui.RoleAlert)
	}, func() {})
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(8), s.Gap(4), s.Radius(16), s.BorderWidth(1),
		s.BorderColor(pnColor(app, func(pal theme.Palette) s.Color { return pal.Line })),
		s.Background(pnColor(app, func(pal theme.Palette) s.Color { return pal.Surface })),
	).Children(func() {
		area := ui.TextArea(draft).Lines(2, 10).Placeholder(func() string { return i18n.T("botpanel.conversationFirst") })
		area.OnTextKey(func(k ui.TextKey) bool {
			if k.Key == ui.KeyEnter && k.Mods&ui.Shift == 0 {
				send()
				return true
			}
			return false
		})
		area.ReadOnly(func() bool { return c.sending.Get() }).Style(
			s.Width(s.Fill), s.Padding(4, 8), s.BorderWidth(0), s.Background(s.Transparent), s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight),
			s.TextColor(pnColor(app, pnInk)), s.PlaceholderColor(pnColor(app, pnSubtle)),
		).Key("botpanel-first").Label(func() string { return i18n.T("botpanel.conversationFirst") })
		if !c.sending.Peek() {
			area.Focus()
		}
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
			pnConvEngine(app, p, botID)
			ui.Box().Style(s.Grow(1))
			empty := func() bool { return strings.TrimSpace(draft.Get()) == "" || c.sending.Get() }
			btn := ui.Box().Style(
				s.Width(28), s.Height(28), s.Radius(14), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
				s.Background(pnColor(app, func(pal theme.Palette) s.Color {
					if empty() {
						return pal.Inset
					}
					return pal.Accent
				})),
			).Key("botpanel-first-send").Label(func() string { return i18n.T("botpanel.send") }).Tooltip(func() string { return i18n.T("botpanel.send") })
			pnActivate(btn, send)
			btn.Disabled(empty)
			btn.Children(func() {
				icons.Icon("send").Style(s.Width(14), s.Height(14), s.TextColor(pnColor(app, func(pal theme.Palette) s.Color {
					if empty() {
						return pal.Subtle
					}
					return pal.Paper
				})))
			})
		})
	})
	ui.Row().Style(s.Gap(8), s.MinHeight(36), s.Padding(0, 12), s.Align(s.Center)).Children(func() {
		toggle := func() { c.bring.Set(!c.bring.Peek()) }
		pnSwitch(app, "botpanel-bring", i18n.T("botpanel.conversationBring"), "", c.bring.Get, toggle)
		label := ui.Text(func() string { return i18n.T("botpanel.conversationBring") }).Style(
			s.FontSize(sz.Meta), s.Cursor(s.CursorPointer), s.TextColor(pnColor(app, pnMuted)))
		label.OnClick(toggle)
	})
}

func (p *panelState) engineName(id string) string {
	if e := p.engine(id); e != nil {
		return e.Name
	}
	return engineLabel(id)
}

func pnConvEngine(app *state.App, p *panelState, botID string) {
	sz := kit.Type(app)
	m := p.m
	c := p.convFor(botID)
	label := func() string {
		p.rev.Get()
		if pins := c.pins.Get(); pins != nil {
			var models []pnModelInfo
			if e := p.engine(pins.engine); e != nil {
				models = e.Models
			}
			model := pnModelLabel(pins.engine, pins.model, models)
			if model == "" {
				model = i18n.T("botpanel.default")
			}
			text := p.engineName(pins.engine) + " · " + model
			if pins.effort != "" {
				text += " · " + pins.effort
			}
			return text
		}
		if text, _ := p.runtimeSummary(botID); text != "" {
			return text
		}
		return i18n.T("botpanel.engine")
	}
	hover := ui.NewSignal(false)
	chip := ui.Row().Style(
		s.Height(28), s.Padding(0, 10), s.Gap(6), s.Radius(14), s.Align(s.Center), s.MinWidth(0), s.Cursor(s.CursorPointer),
		s.Background(pnColor(app, func(pal theme.Palette) s.Color {
			if hover.Get() {
				return pal.Hover
			}
			return s.Transparent
		})),
	).OnHover(hover.Set).PopoverMenuButton(func(menu *ui.Menu) {
		info := m.Engines.Peek()
		ids := append([]string{}, info.Engines...)
		if info.Magpie.Ready {
			ids = append(ids, "rove.magpie")
		}
		pins := c.pins.Peek()
		set := func(next pnPins) func() { return func() { c.pins.Set(&next) } }
		for _, id := range ids {
			var models []pnModelInfo
			if id == "rove.magpie" {
				for _, mm := range info.Magpie.Models {
					name := mm.Label
					if name == "" {
						name = mm.ID
					}
					models = append(models, pnModelInfo{ID: mm.ID, Label: name})
				}
			} else if e := p.engine(id); e != nil {
				models = e.Models
			}
			name := p.engineName(id)
			if id == "rove.magpie" {
				name = "Magpie"
			}
			menu.Submenu(name, func(sub *ui.Menu) {
				cur := pnPins{engine: id}
				if pins != nil && pins.engine == id {
					cur = *pins
				}
				sub.Item(i18n.Peek("botpanel.default")).Radio(pins != nil && pins.engine == id && pins.model == "").
					Disabled(id == "rove.magpie").OnClick(set(pnPins{engine: id, effort: cur.effort}))
				for _, mm := range models {
					sub.Item(pnModelLabel(id, mm.ID, models)).Radio(pins != nil && pins.engine == id && pins.model == mm.ID).
						OnClick(set(pnPins{engine: id, model: mm.ID, effort: cur.effort}))
				}
				if levels := info.EffortLevels[id]; len(levels) > 0 {
					sub.Separator()
					sub.Submenu(i18n.Peek("botpanel.effort"), func(effort *ui.Menu) {
						for _, level := range append([]string{""}, levels...) {
							text := level
							if text == "" {
								text = i18n.Peek("botpanel.default")
							}
							effort.Item(text).Radio(pins != nil && pins.engine == id && pins.effort == level).
								OnClick(set(pnPins{engine: id, model: cur.model, effort: level}))
						}
					})
				}
			})
		}
	}).Key("botpanel-first-engine").Role(ui.RoleButton).Focusable().Label(label).Tooltip(label)
	chip.Children(func() {
		engine := func() *pnEngine {
			if pins := c.pins.Get(); pins != nil {
				return p.engine(pins.engine)
			}
			_, e := p.runtimeSummary(botID)
			return e
		}
		ui.DynamicOn(func() string {
			p.rev.Get()
			if e := engine(); e != nil {
				return e.ID
			}
			return ""
		}, func(string) {
			if e := engine(); e != nil {
				kit.EngineMark(app, pnIcon(e), e.Name, e.ID, 14)
				return
			}
			ui.Icon(pnCPU).Style(s.Width(14), s.Height(14), s.NoShrink(true), s.TextColor(pnColor(app, pnSubtle)))
		})
		ui.Text(label).Style(s.FontSize(sz.Meta), s.SingleLine(true), s.MinWidth(0), s.TextColor(pnColor(app, pnMuted)))
		icons.Icon("chevron-down").Style(s.Width(12), s.Height(12), s.NoShrink(true), s.TextColor(pnColor(app, pnSubtle)))
	})
}

func pnIdleAvatar(app *state.App, m *Model, id, repo string) {
	pose := botPose(Task{}, 0)
	if src, ok := m.avatarImage(id, poseKey(pose)); ok {
		ui.Image(func() ui.ImageSource { return src }).Fit(ui.Cover).Style(s.Width(64), s.Height(64), s.Radius(32), s.NoShrink(true))
		return
	}
	avatar.View(avatar.Props{Repo: repo, Look: m.Look(id), Pose: pose, Size: 64, Ring: app.Palette.Peek().Paper, Lively: true, Follow: true})
}
