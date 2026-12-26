package inbox

import (
	"fmt"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

func Register(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID:    "inbox",
		Title: func() string { return i18n.Peek("inbox.title") },
		Icon:  "inbox",
		View:  View,
	})
}

func View(app *state.App, _ *feature.Registry) {
	m := modelFor(app)
	if c := ui.Current(); c != nil {
		m.ctx = c
		app.Attach(c)
	}
	if m.Open.Peek() != "" {
		m.ClosePeek()
	}
	ui.Shortcut(0, ui.KeyEscape, func() {
		if m.ConfirmAll.Peek() {
			m.ConfirmAll.Set(false)
			return
		}
		if m.Open.Peek() != "" {
			m.ClosePeek()
		}
	})
	ui.Shortcut(0, ui.KeyDown, func() { m.MoveCursor(1) })
	ui.Shortcut(0, ui.KeyUp, func() { m.MoveCursor(-1) })
	ui.Shortcut(0, ui.KeyJ, func() { m.MoveCursor(1) })
	ui.Shortcut(0, ui.KeyK, func() { m.MoveCursor(-1) })
	ui.Shortcut(0, ui.KeyEnter, func() {
		if card, ok := m.CurrentCard(); ok {
			m.OpenCard(card)
		}
	})
	ui.Shortcut(0, ui.KeyD, func() {
		if card, ok := m.CurrentCard(); ok {
			m.MarkCard(card, "handle")
		}
	})
	ui.Shortcut(0, ui.KeyS, func() {
		if card, ok := m.CurrentCard(); ok {
			m.MarkCard(card, "laterOrRestore")
		}
	})
	ui.Dynamic(func() {
		_ = app.Palette.Get()
		ui.Column().Style(
			s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Height(s.Fill), s.Background(app.Palette.Get().Paper),
		).Children(func() {
			header(app, m)
			ui.Dynamic(func() {
				loaded := m.Loaded.Get()
				errText := m.LoadErr.Get()
				if !loaded {
					emptyState(app, i18n.T("inbox.loading"), errText, func() { app.RefreshTasks() })
					return
				}
				body(app, m)
			})
		})
	})
}

func header(app *state.App, m *Model) {
	ui.Row().Style(
		s.Width(s.Fill), s.Height(54), s.Padding(0, 24), s.Gap(12), s.Align(s.Center),
		s.BorderWidth(0, 0, 1, 0), s.BorderColor(app.Palette.Get().LineFaint),
	).Children(func() {
		ui.Text(func() string { return i18n.T("inbox.title") }).Style(
			s.FontSize(16), s.FontWeight(s.Semibold), s.TextColor(app.Palette.Get().Ink),
		)
		ui.Text(func() string { return i18n.T("inbox.hints") }).Style(
			s.FontSize(12), s.Grow(1), s.SingleLine(true),
			s.TextColor(app.Palette.Get().Subtle),
		)
		ui.Dynamic(func() {
			_ = m.Payload.Get()
			_ = m.Handled.Get()
			_ = m.Skipped.Get()
			cards := clearableCards(m)
			pending := len(cards)
			if pending == 0 {
				return
			}
			if m.ConfirmAll.Get() {
				return
			}
			hovered := ui.NewSignal(false)
			label := fmt.Sprintf("%s · %d", i18n.T("inbox.ackAll"), pending)
			ui.Box().Style(
				s.Height(30), s.Padding(0, 12), s.Radius(999), s.Align(s.Center), s.Justify(s.Center),
				s.Cursor(s.CursorPointer), s.BorderWidth(1), s.BorderColor(app.Palette.Get().Line),
				s.Background(func() s.Color {
					if hovered.Get() {
						return app.Palette.Get().Hover
					}
					return app.Palette.Get().Inset
				}),
			).Key("inbox-ack-all").Role(ui.RoleButton).Label(label).
				OnHover(hovered.Set).
				OnClick(func() { m.ConfirmAll.Set(true) }).Children(func() {
				ui.Text(label).Style(
					s.FontSize(12),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			})
		})
	})
}

func confirmBar(app *state.App, m *Model) {
	ui.Dynamic(func() {
		if !m.ConfirmAll.Get() {
			return
		}
		_ = m.Payload.Get()
		_ = m.Handled.Get()
		cards := clearableCards(m)
		count := len(cards)
		p := app.Palette.Get()
		ui.Row().Style(
			s.Width(s.Fill), s.Padding(8, 24, 8, 24), s.Gap(12), s.Align(s.Center),
			s.BorderWidth(0, 0, 1, 0), s.BorderColor(app.Palette.Get().LineFaint),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
		).Children(func() {
			ui.Column().Style(s.Grow(1), s.Gap(2)).Children(func() {
				ui.Text(fmt.Sprintf(i18n.T("inbox.ackAllTitle"), count)).Style(
					s.FontSize(13), s.FontWeight(s.Medium), s.TextColor(app.Palette.Get().Ink),
				)
				ui.Text(func() string { return i18n.T("inbox.ackAllBody") }).Style(
					s.FontSize(12), s.TextColor(app.Palette.Get().Muted),
				)
			})
			linkButton(app, "inbox-confirm-cancel", i18n.T("inbox.close"), func() { m.ConfirmAll.Set(false) }, p.Muted)
			primaryPill(app, "inbox-confirm-all", i18n.T("inbox.ackAll"), func() {
				m.ConfirmAll.Set(false)
				m.HandleAll(cards)
			})
		})
	})
}

func clearableCards(m *Model) []Card {
	cards := m.VisibleCards()
	out := make([]Card, 0, len(cards))
	for _, c := range cards {
		if c.Attention == nil || c.Attention.GateID != "" || c.Attention.State == "decision_needed" || c.Attention.Later {
			continue
		}
		out = append(out, c)
	}
	return out
}

func body(app *state.App, m *Model) {
	_ = m.Payload.Get()
	_ = m.Tabs.Get()
	_ = m.Skipped.Get()
	_ = m.Handled.Get()
	_ = m.Answered.Get()
	_ = m.AnsweredText.Get()
	_ = m.Open.Get()
	_ = m.Cursor.Get()
	_ = m.Chosen.Get()
	_ = m.GatePick.Get()
	_ = m.LookRev.Get()
	confirmBar(app, m)
	cards := m.VisibleCards()
	now := float64(time.Now().UnixMilli())
	ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center)).Children(func() {
			ui.Column().Style(
				s.Width(s.Fill), s.MaxWidth(880), s.Padding(18, 24, 40, 24), s.Gap(8),
			).Children(func() {
				if len(cards) == 0 {
					emptyState(app, i18n.T("inbox.empty"), "", nil)
					return
				}
				interruptedNotice(app, m, cards)
				for _, group := range GroupCards(cards) {
					ui.Text(func() string { return i18n.T("inbox." + group.Section) }).Style(
						s.FontSize(11), s.FontWeight(s.Semibold), s.Padding(10, 8, 2, 8),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
					for _, card := range group.Cards {
						cardView(app, m, card, now)
					}
				}
			})
		})
	})
}

func emptyState(app *state.App, message, errText string, retry func()) {
	ui.Column().Style(
		s.Grow(1), s.Width(s.Fill), s.Align(s.Center), s.Justify(s.Center), s.Gap(10), s.Padding(40),
	).Children(func() {
		ui.Text(message).Style(s.FontSize(13), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
		if errText != "" {
			ui.Text(errText).Style(
				s.FontSize(12), s.MaxWidth(480), s.TextAlign(s.Center),
				s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
			)
		}
		if retry != nil {
			ui.Button(func() string { return i18n.T("inbox.retry") }).Key("inbox-retry").OnClick(retry)
		}
	})
}

func interruptedNotice(app *state.App, m *Model, cards []Card) {
	var rows []Attention
	allResuming := true
	nowMs := float64(time.Now().UnixMilli())
	for _, c := range cards {
		if c.Attention == nil || c.Attention.Interrupted == nil {
			continue
		}
		rows = append(rows, *c.Attention)
		if nowMs-c.Attention.Interrupted.ResumingAt >= 3*60_000 {
			allResuming = false
		}
	}
	if len(rows) == 0 {
		return
	}
	resuming := m.ResumeBusy.Get() || allResuming
	text := i18n.T("inbox.continueAll")
	if resuming {
		text = i18n.T("inbox.continuing")
	} else if len(rows) == 1 {
		text = i18n.T("inbox.continue")
	}
	label := i18n.T("inbox.interruptedOne")
	if len(rows) > 1 {
		label = fmt.Sprintf(i18n.T("inbox.interrupted"), len(rows))
	}
	ui.Row().Style(
		s.Width(s.Fill), s.Padding(10, 12), s.Gap(10), s.Align(s.Center), s.Radius(10),
		s.BorderWidth(1), s.BorderColor(app.Palette.Get().Line),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).Children(func() {
		icons.Icon("alert-triangle").Style(s.Width(16), s.Height(16), s.TextColor(app.Palette.Get().Warning))
		ui.Text(label).Style(s.FontSize(13), s.Grow(1), s.TextColor(app.Palette.Get().Ink))
		linkButton(app, "inbox-interrupted-resume", text, func() {
			if resuming {
				return
			}
			m.resumeAsync(nil)
		}, func() s.Color {
			if resuming {
				return app.Palette.Get().Subtle
			}
			return app.Palette.Get().Accent
		})
	})
}

func cardView(app *state.App, m *Model, card Card, now float64) {
	coords := BuildPeek(card, m.Payload.Peek())
	peekOpen := m.Open.Peek() == card.Key && coords != nil
	active := m.Cursor.Peek() == card.Key
	hovered := ui.NewSignal(false)
	ui.Column().Style(s.Width(s.Fill), s.Gap(0)).Children(func() {
		ui.Row().Style(
			s.Width(s.Fill), s.MinHeight(54), s.Radius(10),
			s.Align(s.Center),
			s.Background(func() s.Color {
				pal := app.Palette.Get()
				if active {
					return pal.Menu
				}
				if hovered.Get() {
					return pal.Hover
				}
				return s.Transparent
			}),
		).OnHover(hovered.Set).Children(func() {
			ui.Row().Style(
				s.Grow(1), s.MinWidth(0), s.MinHeight(54), s.Padding(0, 10, 0, 10), s.Gap(10), s.Align(s.Center),
				s.Cursor(s.CursorPointer),
			).Key("inbox-card:" + card.Key).Role(ui.RoleButton).Label(card.Label).
				OnClick(func() {
					m.Cursor.Set(card.Key)
					m.OpenCard(card)
				}).Children(func() {
				badge := badgeFor(card)
				badgeColor := toneColor(app, badge.Tone)
				if badge.Tone == "success" {
					badgeColor = app.Palette.Get().Subtle
				}
				ui.Box().Style(s.Width(22), s.Height(22), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
					ui.Text(string(badge.Mark)).Style(
						s.FontSize(13), s.FontWeight(s.Bold),
						s.TextColor(func() s.Color { return badgeColor }),
					)
				})
				ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(1)).Children(func() {
					label := card.Label
					if card.Attention != nil && card.Attention.Unread {
						label = "• " + label
					}
					ui.Text(label).Style(
						s.FontSize(13), s.FontWeight(s.Medium), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
					ui.Row().Style(s.Width(s.Fill), s.Gap(5), s.Align(s.Center)).Children(func() {
						if card.Bot != nil {
							ui.Box().Style(s.Width(16), s.Height(16)).Children(func() {
								avatar.View(avatar.Props{
									Repo:  card.Bot.Repo,
									Look:  m.BotLook(card.Bot.ID),
									Pose:  botPose(card.Bot, 0),
									Size:  16,
									Still: true,
									Ring:  app.Palette.Get().Paper,
								})
							})
						}
						sub := card.Project
						if card.Subtitle != "" {
							if sub != "" {
								sub += " · "
							}
							sub += card.Subtitle
						}
						ui.Text(sub).Style(
							s.FontSize(12), s.Grow(1), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
						)
					})
				})
				if badge.Tone != "success" {
					ui.Text(func() string { return i18n.T(badge.StateKey) }).Style(
						s.FontSize(11), s.TextColor(func() s.Color { return toneColor(app, badge.Tone) }),
					)
				}
				ui.Text(compactAge(now-card.At)).Style(
					s.FontSize(11), s.MinWidth(34), s.TextAlign(s.End),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			})
			ui.Row().Style(
				s.Gap(2), s.Padding(0, 8, 0, 4), s.Align(s.Center),
				s.Opacity(func() float32 {
					if peekOpen || active || hovered.Get() {
						return 1
					}
					return 0
				}),
			).Children(func() {
				if coords != nil {
					iconAction(app, "inbox-peek:"+card.Key, "message", peekLabel(coords.Mode), peekOpen, func() {
						m.Cursor.Set(card.Key)
						m.OpenPeek(card.Key)
					})
				}
				if canHandle(card) {
					laterIcon := "repeat"
					laterLabel := i18n.T("inbox.laterAction")
					if card.Attention != nil && card.Attention.Later {
						laterLabel = i18n.T("inbox.restore")
					}
					iconAction(app, "inbox-later:"+card.Key, laterIcon, laterLabel, false, func() {
						m.MarkCard(card, "laterOrRestore")
					})
					iconAction(app, "inbox-ack:"+card.Key, "check", i18n.T("inbox.ack"), false, func() {
						m.MarkCard(card, "handle")
					})
				}
			})
		})
		if peekOpen {
			renderPeek(app, m, card, coords, now)
		}
	})
}

func peekLabel(mode string) string {
	switch mode {
	case PeekGate, PeekMenu:
		return i18n.T("inbox.gateAnswer")
	case PeekMessage:
		return i18n.T("inbox.peekMessage")
	case PeekOwed, PeekReadonly:
		return i18n.T("inbox.showOutput")
	default:
		return i18n.T("inbox.reply")
	}
}

func badgeFor(card Card) Badge {
	if card.Attention == nil {
		return Badge{MarkAlert, "attention", "inbox.state.error"}
	}
	interrupted := card.Attention.Interrupted != nil
	return InboxBadge(card.Attention.State, interrupted, card.Owed)
}

func canHandle(card Card) bool {
	a := card.Attention
	return a != nil && a.GateID == "" && a.State != "decision_needed"
}
