package inbox

import (
	"fmt"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/desktop"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func Register(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID:    "inbox",
		Title: func() string { return i18n.Peek("inbox.title") },
		Icon:  "inbox",
		View:  func(*state.App, *feature.Registry) {},
	})
}

func Overlay(app *state.App, reg *feature.Registry) {
	m := modelFor(app)
	c := ui.Current()
	m.reg, m.ctx = reg, c
	desktop.AttachToasts(c)
	ui.Watch(func() string { return app.Page.Get() }, func(page, prev string) {
		if page != "inbox" {
			return
		}
		m.show()
		if prev == "inbox" {
			prev = ""
		}
		app.Page.Set(prev)
	})
	ui.Watch(func() bool { return m.open.Get() }, func(open, _ bool) {
		if !open {
			m.hide()
		}
	})
	ui.DialogBase(m.open, func(backdrop, panel ui.Element) {
		size := c.Size()
		backdrop.Style(
			s.Align(s.Center), s.Justify(s.Start), s.Padding(24),
			s.PaddingTop(func() float32 { return size.Peek().Height * 0.12 }),
			s.Background(s.RGBA(0, 0, 0, 0.4)),
		)
		panel.Label(func() string { return i18n.T("inbox.title") }).Style(
			s.Width(620), s.MaxWidth(s.Percent(100)), s.MaxHeight(s.Percent(76)),
			s.Padding(24), s.Gap(16), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Shadow(s.BoxShadow{Y: 16, Blur: 48, Color: s.RGBA(0, 0, 0, 0.5)}),
		)
		m.dialog()
	})
}

func (m *Model) scale() theme.TypeScale {
	return theme.Type(func() float64 { return m.app.Prefs.Get().UIFontSize })
}

func (m *Model) pal() theme.Palette { return m.app.Palette.Get() }

func (m *Model) dialog() {
	sz := m.scale()
	m.shortcuts()
	ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
		ui.Text(func() string { return i18n.T("inbox.title") }).Style(
			s.FontSize(sz.Display), s.FontWeight(s.Semibold), s.LineHeight(theme.BodyLineHeight), s.Grow(1), s.SingleLine(true),
			s.TextColor(func() s.Color { return m.pal().Ink }),
		)
		m.iconButton("inbox-close", "close", i18n.Peek("inbox.close"), 28, false, func() { m.hide() })
	})
	ui.ScrollView().Style(s.Width(s.Fill), s.MinHeight(0), s.Shrink(1)).Children(func() {
		ui.Column().Key("inbox-body").Style(s.Width(s.Fill), s.Gap(12), s.Padding(2)).Focusable().AutoFocus().Children(func() {
			ui.Dynamic(m.body)
		})
	})
}

func (m *Model) shortcuts() {
	with := func(fn func(Card)) func() {
		return func() {
			if card, ok := m.current(m.rows()); ok {
				fn(card)
			}
		}
	}
	step := func(by int) func() {
		return func() {
			m.move(by)
			m.engaged = true
			m.reveal = m.cursor.Peek()
		}
	}
	ui.Shortcut(0, ui.KeyDown, step(1))
	ui.Shortcut(0, ui.KeyUp, step(-1))
	ui.Shortcut(0, ui.KeyJ, step(1))
	ui.Shortcut(0, ui.KeyK, step(-1))
	ui.Shortcut(0, ui.KeyEnter, func() {
		if m.confirm.Peek() {
			m.handleAll()
			return
		}
		with(m.activate)()
	})
	ui.Shortcut(0, ui.KeyS, with(func(c Card) { m.mark(c, "later") }))
	ui.Shortcut(0, ui.KeyD, with(func(c Card) { m.mark(c, "handle") }))
	ui.Shortcut(ui.Shift, ui.KeyD, func() {
		if attention, _ := m.cards(); len(clearable(attention)) > 0 {
			m.confirm.Set(true)
		}
	})
	ui.DynamicOn(func() bool { return m.confirm.Get() || m.peeked.Get() != "" }, func(layered bool) {
		if !layered {
			return
		}
		ui.Shortcut(0, ui.KeyEscape, func() {
			if m.confirm.Peek() {
				m.confirm.Set(false)
				return
			}
			m.closePeek()
		})
	})
}

func (m *Model) body() {
	_ = m.tick.Get()
	_ = m.looks.Get()
	_ = m.cursor.Get()
	_ = m.peeked.Get()
	_ = m.step.Get()
	sz := m.scale()
	attention, recent := m.cards()
	pending := len(clearable(attention))
	botID := m.app.InboxBot.Get()

	ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Padding(0, 8), s.Align(s.Center)).Children(func() {
		ui.Text(func() string { return i18n.T("inbox.hints") }).Style(
			s.FontSize(sz.Meta), s.Grow(1), s.MinWidth(0), s.Wrap(true),
			s.TextColor(func() s.Color { return m.pal().Subtle }),
		)
		if botID != "" {
			m.botFilter(botID)
		}
		if pending > 0 {
			m.button("inbox-ack-all", i18n.T("inbox.ackAll"), pillButton, nil, func() { m.confirm.Set(true) })
		}
	})
	if m.confirm.Get() && pending > 0 {
		m.confirmBox(pending)
	}
	m.interrupted(attention, botID != "")
	if len(attention) == 0 && len(recent) == 0 {
		ui.Text(func() string { return i18n.T("inbox.empty") }).Style(
			s.FontSize(sz.Body), s.Width(s.Fill), s.TextAlign(s.Center), s.Padding(32, 8),
			s.TextColor(func() s.Color { return m.pal().Muted }),
		)
		return
	}
	now := float64(time.Now().UnixMilli())
	current, _ := m.current(append(append([]Card{}, attention...), recent...))
	section := func(name string, cards []Card) {
		if len(cards) == 0 {
			return
		}
		ui.Column().Key("inbox-section:"+name).Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
			ui.Text(func() string { return i18n.T("inbox." + name) }).Style(
				s.FontSize(sz.Meta), s.FontWeight(s.Semibold), s.Padding(4, 8, 2, 8),
				s.TextColor(func() s.Color { return m.pal().Muted }),
			)
			for _, card := range cards {
				m.row(card, card.Key == current.Key, now)
			}
		})
	}
	for _, name := range state.InboxSections {
		var group []Card
		for _, c := range attention {
			if c.Section == name {
				group = append(group, c)
			}
		}
		section(name, group)
	}
	section("recent", recent)
}

func (m *Model) botFilter(botID string) {
	for _, t := range m.app.Payload.Peek().Tasks {
		if t.ID != botID {
			continue
		}
		bot := t
		m.button("inbox-show-all", bot.Name(), pillButton, nil, func() { m.app.InboxBot.Set("") }, func() {
			avatar.View(avatar.Props{Repo: bot.Repo, Look: m.botLook(bot.ID), Pose: botPose(&bot), Size: 16, Still: true, Ring: m.pal().Sidebar})
		}, func() {
			icons.Icon("close").Style(s.Width(12), s.Height(12), s.TextColor(func() s.Color { return m.pal().Muted }))
		}).Tooltip(func() string { return i18n.T("inbox.showAll") })
		return
	}
}

func (m *Model) confirmBox(count int) {
	sz := m.scale()
	ui.Column().Style(
		s.Width(s.Fill), s.Gap(4), s.Padding(16), s.Radius(12), s.BorderWidth(1),
		s.BorderColor(func() s.Color { return m.pal().Line }),
		s.Background(func() s.Color { return m.pal().Inset }),
	).Children(func() {
		ui.Text(fmt.Sprintf(i18n.T("inbox.ackAllTitle"), count)).Style(
			s.FontSize(sz.Body), s.FontWeight(s.Semibold), s.TextColor(func() s.Color { return m.pal().Ink }))
		ui.Text(func() string { return i18n.T("inbox.ackAllBody") }).Style(
			s.FontSize(sz.Meta), s.LineHeight(1.5), s.Wrap(true), s.TextColor(func() s.Color { return m.pal().Subtle }))
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Justify(s.End), s.PaddingTop(12)).Children(func() {
			m.button("inbox-confirm-cancel", i18n.T("inbox.cancel"), raisedButton, nil, func() { m.confirm.Set(false) })
			m.button("inbox-confirm-all", i18n.T("inbox.ackAll"), dangerButton, nil, m.handleAll)
		})
	})
}

func (m *Model) interrupted(attention []Card, filtered bool) {
	var rows []state.Attention
	resuming := true
	now := float64(time.Now().UnixMilli())
	for _, c := range attention {
		if c.Row.Interrupted == nil {
			continue
		}
		rows = append(rows, *c.Row)
		resuming = resuming && now-c.Row.Interrupted.ResumingAt < 3*60_000
	}
	if len(rows) == 0 {
		return
	}
	resuming = resuming || m.busy.Get()["resume"]
	label, action := i18n.T("inbox.interruptedOne"), i18n.T("inbox.continue")
	if len(rows) > 1 {
		label, action = fmt.Sprintf(i18n.T("inbox.interrupted"), len(rows)), i18n.T("inbox.continueAll")
	}
	if resuming {
		action = i18n.T("inbox.continuing")
	}
	ui.Row().Style(
		s.Width(s.Fill), s.Padding(8, 12), s.Gap(12), s.Align(s.Center), s.Radius(8),
		s.Background(func() s.Color { return m.pal().Inset }),
	).Children(func() {
		ui.Text(label).Style(s.FontSize(m.scale().Body), s.Grow(1), s.MinWidth(0), s.TextColor(func() s.Color { return m.pal().Ink }))
		m.button("inbox-resume", action, linkStyle, func() bool { return resuming }, func() {
			if filtered {
				m.resume(rows)
				return
			}
			m.resume(nil)
		})
	})
}

type buttonKind int

const (
	pillButton buttonKind = iota
	raisedButton
	dangerButton
	linkStyle
	outlineButton
)

func (m *Model) button(key, label string, kind buttonKind, disabled func() bool, onClick func(), around ...func()) ui.Element {
	hovered := ui.NewSignal(false)
	off := func() bool { return disabled != nil && disabled() }
	radius, height := float32(8), float32(28)
	if kind == pillButton {
		radius = 999
	}
	if kind == raisedButton || kind == dangerButton {
		height = 32
	}
	el := ui.Button("").Key(key).Label(label).Disabled(off).OnHover(hovered.Set).OnClick(func() {
		if !off() {
			onClick()
		}
	})
	el.Style(
		s.MinHeight(height), s.Padding(0, 12), s.Radius(radius), s.Gap(6), s.Align(s.Center), s.Justify(s.Center), s.NoShrink(true),
		s.BorderWidth(map[bool]float32{true: 1}[kind == pillButton || kind == outlineButton]),
		s.BorderColor(func() s.Color { return m.pal().Line }),
		s.Background(func() s.Color {
			p := m.pal()
			switch {
			case kind == dangerButton:
				return p.Error
			case hovered.Get() && !off():
				return p.Hover
			case kind == raisedButton:
				return p.Menu
			}
			return s.Transparent
		}),
	).Children(func() {
		if len(around) > 0 {
			around[0]()
		}
		ui.Text(label).Style(s.FontSize(m.scale().Meta), s.SingleLine(true), s.TextColor(func() s.Color {
			p := m.pal()
			switch {
			case off():
				return p.Subtle
			case kind == dangerButton:
				return p.Paper
			case kind == linkStyle:
				return p.Accent
			}
			return p.Ink
		}))
		if len(around) > 1 {
			around[1]()
		}
	})
	return el
}

func (m *Model) iconButton(key, icon, label string, size float32, on bool, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	el := ui.Button("").Key(key).Label(label).Tooltip(label).OnHover(hovered.Set).OnClick(onClick)
	el.Style(
		s.Width(size), s.Height(size), s.Padding(0), s.Radius(999), s.NoShrink(true), s.BorderWidth(0),
		s.Align(s.Center), s.Justify(s.Center),
		s.Background(func() s.Color {
			p := m.pal()
			switch {
			case on:
				return p.AccentSoft
			case hovered.Get():
				return p.Hover
			}
			return s.Transparent
		}),
	).Children(func() {
		icons.Icon(icon).Style(s.Width(15), s.Height(15), s.TextColor(func() s.Color {
			p := m.pal()
			switch {
			case on:
				return p.Accent
			case hovered.Get():
				return p.Ink
			}
			return p.Muted
		}))
	})
	return el
}
