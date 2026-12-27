package inbox

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func (m *Model) row(card Card, current bool, now float64) {
	sz := kit.Type(m.app)
	peek := buildPeek(card, m.app.Payload.Peek())
	peeking := peek != nil && m.peeked.Peek() == card.Key
	handle := canHandle(card)
	showActions := (peek != nil || handle) && (peeking || (current && m.engaged))
	var badge state.Badge
	if card.Row != nil {
		badge = badgeFor(card)
	}
	done := badge.Tone == "success"
	tone := func() s.Color {
		p := m.pal()
		switch badge.Tone {
		case "warning":
			return p.Warning
		case "attention":
			return p.Error
		}
		return p.Subtle
	}
	ui.Column().Key("inbox-item:" + card.Key).Style(s.Width(s.Fill)).Children(func() {
		line := ui.Row().Style(
			s.Width(s.Fill), s.MinHeight(48), s.Radius(8), s.Align(s.Center), s.Gap(4),
			s.Background(func() s.Color {
				if current {
					return m.pal().Menu
				}
				return s.Transparent
			}),
		).OnHover(func(in bool) {
			if in {
				m.engaged = true
				m.cursor.Set(card.Key)
			}
		}).ContextMenu(func(menu *ui.Menu) { m.menu(menu, card, peek) })
		line.Children(func() {
			main := ui.Button("").Key("inbox-card:" + card.Key).Label(card.Label).OnClick(func() {
				m.cursor.Set(card.Key)
				m.activate(card)
			})
			if done {
				main.Tooltip(func() string { return i18n.T("inbox.jumpReview") })
			}
			main.Style(
				s.Grow(1), s.MinWidth(0), s.MinHeight(48), s.Padding(4, 8), s.Gap(8), s.Align(s.Center),
				s.Radius(8), s.BorderWidth(0), s.Background(s.Transparent),
			).Children(func() {
				ui.Row().Style(s.Width(20), s.NoShrink(true), s.Justify(s.Center)).Children(func() {
					ui.Text(badge.Mark).Style(s.FontSize(sz.Body), s.FontWeight(s.Bold), s.TextColor(tone))
				})
				ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2), s.Align(s.Start)).Children(func() {
					label := card.Label
					if card.Row != nil && card.Row.Unread {
						label = "• " + label
					}
					ui.Text(label).Style(s.FontSize(sz.Body), s.FontWeight(s.Medium), s.SingleLine(true),
						s.TextColor(func() s.Color { return m.pal().Ink }))
					ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Align(s.Center)).Children(func() {
						if bot := card.Bot; bot != nil {
							avatar.View(avatar.Props{Repo: bot.Repo, Look: m.botLook(bot.ID), Pose: botPose(bot), Size: 16, Still: true, Ring: m.pal().Sidebar})
						}
						var parts []string
						for _, part := range []string{card.Project, card.Sub} {
							if part != "" {
								parts = append(parts, part)
							}
						}
						ui.Text(strings.Join(parts, " · ")).Style(s.FontSize(sz.Meta), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
							s.TextColor(func() s.Color { return m.pal().Subtle }))
					})
				})
				if card.Row != nil && !done {
					ui.Text(func() string { return i18n.T(badge.StateKey) }).Style(
						s.FontSize(sz.Meta), s.NoShrink(true), s.TextColor(tone))
				}
				if !showActions {
					ui.Text(kit.Age(now-card.At)).Style(s.FontSize(sz.Meta), s.MinWidth(76), s.NoShrink(true), s.TextAlign(s.End),
						s.TextColor(func() s.Color { return m.pal().Subtle }))
				}
			})
			if !showActions {
				return
			}
			ui.Row().Style(s.Gap(2), s.PaddingRight(8), s.NoShrink(true), s.MinWidth(76), s.Justify(s.End)).Children(func() {
				if peek != nil {
					m.rowAction("inbox-peek:"+card.Key, "corner-up-left", peekLabel(peek.Mode), peeking, func() { m.togglePeek(card) })
				}
				if handle {
					icon := "clock"
					if card.Row.Later {
						icon = "undo"
					}
					m.rowAction("inbox-later:"+card.Key, icon, laterLabel(card), false, func() { m.mark(card, "later") })
					m.rowAction("inbox-ack:"+card.Key, "check", i18n.T("inbox.ack"), false, func() { m.mark(card, "handle") })
				}
			})
		})
		if m.reveal == card.Key {
			m.reveal = ""
			line.ScrollIntoView(ui.ScrollIntoViewOptions{})
		}
		if peeking {
			m.peekBody(card, *peek)
		}
	})
}

func (m *Model) rowAction(key, icon, label string, on bool, onClick func()) {
	kit.IconButton(m.app, kit.IconButtonProps{Key: key, Icon: icon, Label: kit.Fixed(label), Size: 26, IconSize: 15,
		Active: func() bool { return on }, OnClick: onClick})
}

func (m *Model) menu(menu *ui.Menu, card Card, peek *Peek) {
	if peek != nil {
		menu.Item(peekLabel(peek.Mode)).OnClick(func() { m.togglePeek(card) })
	}
	open := i18n.T("inbox.openTab")
	if card.Row != nil && card.Row.State == "turn_complete" {
		open = i18n.T("inbox.jumpReview")
	}
	menu.Item(open).OnClick(func() { m.jump(card) })
	if canHandle(card) {
		menu.Item(laterLabel(card)).OnClick(func() { m.mark(card, "later") })
		menu.Item(i18n.T("inbox.ack")).OnClick(func() { m.mark(card, "handle") })
	}
}

func laterLabel(card Card) string {
	if card.Row.Later {
		return i18n.T("inbox.restore")
	}
	return i18n.T("inbox.later")
}

func peekLabel(mode string) string {
	switch mode {
	case peekGate, peekMenu:
		return i18n.T("inbox.gateAnswer")
	case peekMessage:
		return i18n.T("inbox.peekMessage")
	case peekOwed, peekReadonly:
		return i18n.T("inbox.showOutput")
	}
	return i18n.T("inbox.reply")
}

func botPose(t *state.Task) avatar.Pose {
	if t.RowStatus != nil {
		switch t.RowStatus.Kind {
		case "needs-input":
			return avatar.Waiting
		case "running":
			return avatar.Working
		case "busy":
			if t.RowStatus.Reason != "deleting" {
				return avatar.Working
			}
		case "unseen":
			return avatar.Done
		case "attention":
			if t.RowStatus.Reason == "rate_limited" && t.RowStatus.AutoResumes {
				return avatar.Asleep
			}
			return avatar.Failed
		}
	}
	if t.Status == "error" {
		return avatar.Failed
	}
	return avatar.Idle
}
