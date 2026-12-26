package inbox

import (
	"fmt"
	"math"
	"strings"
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
		Title: func() string { return i18n.T("inbox.title") },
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
					emptyState(app, i18n.T("inbox.loading"), errText, func() { go m.refresh() })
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
	_ = m.GateLookOpen.Get()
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

func toneColor(app *state.App, tone string) s.Color {
	p := app.Palette.Get()
	switch tone {
	case "success":
		return p.Success
	case "warning":
		return p.Warning
	case "attention":
		return p.Error
	default:
		return p.Subtle
	}
}

func iconAction(app *state.App, key, iconName, label string, active bool, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Width(26), s.Height(26), s.Radius(999), s.Align(s.Center), s.Justify(s.Center),
		s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if active {
				return p.AccentSoft
			}
			if hovered.Get() {
				return p.Hover
			}
			return s.Transparent
		}),
	).Key(key).Role(ui.RoleButton).Label(label).Tooltip(label).
		OnHover(hovered.Set).OnClick(onClick).Children(func() {
		icons.Icon(iconName).Style(
			s.Width(15), s.Height(15),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if active {
					return p.Accent
				}
				if hovered.Get() {
					return p.Ink
				}
				return p.Muted
			}),
		)
	})
}

func linkButton(app *state.App, key, label string, onClick func(), color any) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Padding(4, 6), s.Radius(6), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).Key(key).Role(ui.RoleButton).Label(label).OnHover(hovered.Set).OnClick(onClick).Children(func() {
		ui.Text(label).Style(
			s.FontSize(12),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				switch c := color.(type) {
				case s.Color:
					return c
				case func() s.Color:
					return c()
				}
				if hovered.Get() {
					return p.Ink
				}
				return p.Accent
			}),
		)
	})
}

func primaryPill(app *state.App, key, label string, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Height(30), s.Padding(0, 14), s.Radius(999), s.Align(s.Center), s.Justify(s.Center),
		s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if hovered.Get() {
				return p.AccentHover
			}
			return p.Accent
		}),
	).Key(key).Role(ui.RoleButton).Label(label).OnHover(hovered.Set).OnClick(onClick).Children(func() {
		ui.Text(label).Style(
			s.FontSize(12), s.FontWeight(s.Medium),
			s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
		)
	})
}

func renderPeek(app *state.App, m *Model, card Card, peek *Peek, now float64) {
	p := app.Palette.Get()
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(2, 14, 12, 14), s.Gap(8),
	).Children(func() {
		handoffRow(app, card)
		switch peek.Mode {
		case PeekGate:
			gateSteps(app, m, card, peek)
		case PeekOwed:
			owedView(app, m, peek)
		case PeekMenu:
			menuView(app, m, card, peek)
		case PeekReadonly:
			tailView(app, m, card.Key, peek.TabID)
			ui.Row().Style(s.Width(s.Fill)).Children(func() {
				linkButton(app, "inbox-open:"+card.Key, i18n.T("inbox.openTab"), func() { m.OpenTask(card.TaskID) }, p.Accent)
			})
		case PeekMessage:
			messageView(app, m, card)
		default:
			tailView(app, m, card.Key, peek.TabID)
			replyField(app, m, replyDraftKey(peek.TaskID, peek.TabID), "reply:"+peek.TaskID+"/"+peek.TabID,
				i18n.T("inbox.replyPlaceholder"), func(text string) {
					m.sendReplyAsync(replyDraftKey(peek.TaskID, peek.TabID), peek.TaskID, peek.TabID, text, card.Label, func() {
						if canHandle(card) && card.Attention != nil && card.Attention.DeliveryID == "" {
							m.episodeAsync(*card.Attention, "handle")
						}
						m.ClosePeek()
					})
				})
		}
		if peek.Mode == PeekGate || peek.Mode == PeekMenu {
			tailView(app, m, card.Key, peek.TabID)
		}
	})
}

func messageView(app *state.App, m *Model, card Card) {
	from := m.MessageFrom.Get()
	body := m.MessageBody.Get()
	if body == "" {
		body = "…"
	} else if body == unreadableTail {
		body = i18n.T("inbox.messageUnreadable")
	}
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
		icons.Icon("inbox").Style(s.Width(16), s.Height(16), s.TextColor(app.Palette.Get().Subtle))
		if from != "" {
			ui.Text(from).Style(s.FontSize(13), s.FontWeight(s.Medium), s.Grow(1), s.TextColor(app.Palette.Get().Ink))
		} else {
			ui.Box().Style(s.Grow(1))
		}
		busy := func() bool { return m.Busy.Get()["toAgent:"+card.TaskID] }
		hovered := ui.NewSignal(false)
		label := i18n.T("inbox.toAgent")
		ui.Box().Style(
			s.Height(28), s.Padding(0, 10), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
			s.Cursor(s.CursorPointer), s.BorderWidth(1), s.BorderColor(app.Palette.Get().Line),
			s.Opacity(func() float32 {
				if busy() {
					return 0.6
				}
				return 1
			}),
			s.Background(func() s.Color {
				if hovered.Get() {
					return app.Palette.Get().Hover
				}
				return app.Palette.Get().Inset
			}),
		).Key("inbox-to-agent:" + card.Key).Role(ui.RoleButton).Label(label).
			OnHover(hovered.Set).OnClick(func() {
			if busy() {
				return
			}
			m.ToAgentAsync(card.TaskID)
		}).Children(func() {
			ui.Text(label).Style(s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
		})
	})
	ui.Text(func() string { return body }).Selectable().Style(
		s.FontSize(13), s.LineHeight(1.5), s.Wrap(true),
		s.TextColor(app.Palette.Get().Ink),
	)
}

func handoffRow(app *state.App, card Card) {
	if card.Task == nil {
		return
	}
	task := *card.Task
	summary := ""
	if task.Report != nil {
		for _, line := range strings.Split(task.Report.Summary, "\n") {
			if strings.TrimSpace(line) != "" {
				summary = strings.TrimSpace(line)
				break
			}
		}
	}
	added, deleted, files := 0, 0, 0
	if task.Changes != nil && !task.Changes.Unreadable {
		files = task.Changes.Added + task.Changes.Deleted
		added = task.Changes.Added
		deleted = task.Changes.Deleted
	}
	if summary == "" && added == 0 && deleted == 0 && files == 0 {
		return
	}
	label := i18n.T("inbox.changed")
	if summary != "" {
		label = i18n.T("inbox.delivered")
	}
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
		ui.Text(label).Style(s.FontSize(12), s.TextColor(app.Palette.Get().Subtle))
		if summary != "" {
			ui.Text(summary).Style(
				s.FontSize(12), s.Grow(1), s.SingleLine(true),
				s.TextColor(app.Palette.Get().Ink),
			)
		} else {
			ui.Box().Style(s.Grow(1))
		}
		ui.Row().Style(s.Gap(4)).Children(func() {
			if added > 0 {
				ui.Text(fmt.Sprintf("+%d", added)).Style(s.FontSize(12), s.TextColor(app.Palette.Get().DiffAdded))
			}
			if deleted > 0 {
				ui.Text(fmt.Sprintf("−%d", deleted)).Style(s.FontSize(12), s.TextColor(app.Palette.Get().DiffRemoved))
			}
			if files > 0 {
				text := i18n.T("inbox.files")
				if files == 1 {
					text = i18n.T("inbox.oneFile")
				} else {
					text = fmt.Sprintf(text, files)
				}
				ui.Text(text).Style(s.FontSize(12), s.TextColor(app.Palette.Get().Subtle))
			}
		})
	})
}

func tailView(app *state.App, m *Model, key, tabID string) {
	if tabID == "" {
		return
	}
	ui.DynamicOn(func() string {
		val, ok := m.Tail.Get()[key]
		if !ok {
			return "\x00loading"
		}
		return val
	}, func(val string) {
		text := val
		switch val {
		case "\x00loading":
			text = "…"
		case unreadableTail:
			text = i18n.T("inbox.outputUnreadable")
		case "":
			text = i18n.T("inbox.noOutput")
		}
		ui.ScrollView().Style(
			s.MaxHeight(220), s.Width(s.Fill), s.Padding(8, 12), s.Radius(8),
			s.Background(app.Palette.Get().Inset),
		).Children(func() {
			ui.Text(func() string { return text }).Style(
				s.Font("monospace"), s.FontSize(12), s.LineHeight(1.4),
				s.TextColor(func() s.Color {
					if val == unreadableTail || val == "" || val == "\x00loading" {
						return app.Palette.Get().Subtle
					}
					return app.Palette.Get().Muted
				}),
			)
		})
	})
}

func gateSteps(app *state.App, m *Model, card Card, peek *Peek) {
	answered := m.Answered.Get()
	skipped := m.Skipped.Get()
	var gates []Gate
	for _, g := range peek.Gates {
		if answered[g.ID] || skipped[g.ID] {
			continue
		}
		gates = append(gates, g)
	}
	if len(gates) == 0 {
		answeredLabel := ""
		for _, g := range peek.Gates {
			if answered[g.ID] {
				if text := m.AnsweredText.Get()[g.ID]; text != "" {
					answeredLabel = text
				} else if chosen := m.Chosen.Get()[g.ID]; chosen != "" {
					answeredLabel = optionLabel(g, chosen)
				}
				break
			}
		}
		if answeredLabel != "" {
			ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
				icons.Icon("check").Style(s.Width(15), s.Height(15), s.TextColor(app.Palette.Get().Success))
				ui.Text(fmt.Sprintf(i18n.T("inbox.gateAnswered"), answeredLabel)).Style(
					s.FontSize(13), s.TextColor(app.Palette.Get().Ink),
				)
			})
		}
		return
	}
	currentIdx := 0
	picked := m.GatePick.Get()
	if picked != "" {
		for i, g := range gates {
			if g.ID == picked {
				currentIdx = i
				break
			}
		}
	}
	if len(gates) > 1 {
		ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Wrap(true)).Children(func() {
			for i, g := range gates {
				idx := i
				gate := g
				on := idx == currentIdx
				label := fmt.Sprintf("%d", idx+1)
				hovered := ui.NewSignal(false)
				ui.Box().Style(
					s.MinWidth(26), s.Height(24), s.Padding(0, 8), s.Radius(6), s.Align(s.Center), s.Justify(s.Center),
					s.Cursor(s.CursorPointer),
					s.BorderWidth(1), s.BorderColor(func() s.Color {
						if on {
							return app.Palette.Get().Accent
						}
						return app.Palette.Get().Line
					}),
					s.Background(func() s.Color {
						if on {
							return app.Palette.Get().AccentSoft
						}
						if hovered.Get() {
							return app.Palette.Get().Hover
						}
						return s.Transparent
					}),
				).Key("inbox-gate-step-" + gate.ID).Role(ui.RoleButton).Label(label).
					OnHover(hovered.Set).OnClick(func() { m.GatePick.Set(gate.ID) }).Children(func() {
					ui.Text(label).Style(
						s.FontSize(12),
						s.TextColor(func() s.Color {
							if on {
								return app.Palette.Get().Accent
							}
							return app.Palette.Get().Muted
						}),
					)
				})
			}
		})
	}
	gate := gates[currentIdx]
	gateCard(app, m, gate)
}

func optionLabel(gate Gate, key string) string {
	for _, o := range gate.Options {
		if o.Key == key {
			return o.Label
		}
	}
	return key
}

func gateCard(app *state.App, m *Model, gate Gate) {
	p := app.Palette.Get()
	openLook := m.GateLookOpen.Get() == gate.ID
	chosen := m.Chosen.Get()[gate.ID]
	answer := m.Answered.Get()[gate.ID]
	var skips []string
	for _, g := range m.cardGates(gate) {
		if !g.Held {
			skips = append(skips, g.ID)
		}
	}
	ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Start)).Children(func() {
		ui.Text(gate.Question).Style(
			s.FontSize(14), s.LineHeight(1.45), s.Grow(1), s.Wrap(true),
			s.TextColor(app.Palette.Get().Ink),
		)
		if len(skips) > 0 && !answer {
			iconAction(app, "inbox-gate-skip:"+gate.ID, "close", i18n.T("inbox.skipQuestion"), false, func() {
				m.skipAsync(skips)
			})
		}
	})
	if gate.Context != "" {
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Stretch)).Children(func() {
			ui.Box().Style(s.Width(2), s.Background(app.Palette.Get().Line))
			ui.Text(gate.Context).Style(
				s.FontSize(12), s.LineHeight(1.45), s.Padding(0, 0, 0, 8), s.Grow(1), s.Wrap(true),
				s.TextColor(app.Palette.Get().Muted),
			)
		})
	}
	look, hasLook := m.CurrentLook(gate)
	if hasLook {
		ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Center)).Children(func() {
				ui.Box().Style(s.Width(44), s.Height(44)).Children(func() {
					avatar.View(avatar.Props{Repo: "", Look: look, Pose: avatar.Idle, Size: 44, Still: true})
				})
				if !answer {
					label := i18n.T("inbox.faceEdit")
					linkButton(app, "inbox-gate-face:"+gate.ID, label, func() {
						if openLook {
							m.GateLookOpen.Set("")
						} else {
							m.GateLookOpen.Set(gate.ID)
						}
					}, p.Muted)
				}
			})
			if openLook {
				avatar.LookPicker(p, "", look, func(next avatar.Look) {
					m.SetPickedLook(gate.ID, next)
				})
			}
		})
	}
	if answer {
		return
	}
	if chosen != "" {
		label := optionLabel(gate, chosen)
		ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
			icons.Icon("check").Style(s.Width(15), s.Height(15), s.TextColor(app.Palette.Get().Success))
			ui.Text(fmt.Sprintf(i18n.T("inbox.gateAnswered"), label)).Style(
				s.FontSize(13), s.TextColor(app.Palette.Get().Ink),
			)
		})
		return
	}
	busyKey := "gate:" + gate.ID
	for _, opt := range gate.Options {
		option := opt
		selected := false
		best := option.Key == gate.Recommended
		hovered := ui.NewSignal(false)
		ui.Row().Style(
			s.Width(s.Fill), s.MinHeight(36), s.Padding(9, 12), s.Radius(8), s.Gap(8), s.Align(s.Start),
			s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				pal := app.Palette.Get()
				if selected {
					return pal.AccentSoft
				}
				if hovered.Get() {
					return pal.Hover
				}
				return pal.Inset
			}),
			s.Opacity(func() float32 {
				if m.Busy.Get()[busyKey] {
					return 0.6
				}
				return 1
			}),
		).Key("inbox-option-" + gate.ID + ":" + option.Key).Role(ui.RoleButton).Label(option.Label).
			OnHover(hovered.Set).OnClick(func() {
			if m.Busy.Peek()[busyKey] {
				return
			}
			m.answerGateAsync(gate, option.Key, "")
		}).Children(func() {
			ui.Box().Style(s.Width(16), s.Height(20), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
				if best {
					ui.Text("★").Style(s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Accent }))
				} else {
					ui.Box().Style(s.Width(5), s.Height(5), s.Radius(999), s.Background(func() s.Color { return app.Palette.Get().Subtle }))
				}
			})
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
				weight := s.Medium
				if best {
					weight = s.Semibold
				}
				ui.Text(option.Label).Style(
					s.FontSize(13), s.FontWeight(weight), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				if option.Detail != "" {
					ui.Text(option.Detail).Style(
						s.FontSize(12), s.Wrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}
			})
			icons.Icon("chevron-right").Style(s.Width(14), s.Height(14), s.TextColor(app.Palette.Get().Subtle))
		})
	}
	replyField(app, m, gateDraftKey(gate.ID), busyKey, i18n.T("inbox.gateAnswerHint"), func(text string) {
		if text == "" {
			return
		}
		if m.Busy.Peek()[busyKey] {
			return
		}
		m.answerGateAsync(gate, "", text)
	})
}

func (m *Model) cardGates(current Gate) []Gate {
	for _, c := range m.VisibleCards() {
		for _, g := range c.GroupGates {
			if g.ID == current.ID {
				return c.GroupGates
			}
		}
	}
	return []Gate{current}
}

func owedView(app *state.App, m *Model, peek *Peek) {
	var gate *Gate
	for i := range peek.Gates {
		if peek.Gates[i].Status == "answered" {
			g := peek.Gates[i]
			gate = &g
			break
		}
	}
	if gate == nil {
		return
	}
	answer := ""
	if gate.Answer != nil {
		if gate.Answer.Option != "" {
			answer = optionLabel(*gate, gate.Answer.Option)
		} else {
			answer = gate.Answer.Text
		}
	}
	ui.Text(gate.Question).Style(
		s.FontSize(14), s.LineHeight(1.45), s.Wrap(true), s.TextColor(app.Palette.Get().Ink),
	)
	if gate.Context != "" {
		ui.Text(gate.Context).Style(
			s.FontSize(12), s.LineHeight(1.45), s.Wrap(true), s.TextColor(app.Palette.Get().Muted),
		)
	}
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(10, 12), s.Gap(6), s.Radius(8),
		s.BorderWidth(1), s.BorderColor(app.Palette.Get().Line),
		s.Background(app.Palette.Get().Inset),
	).Children(func() {
		ui.Text(answer).Style(s.FontSize(13), s.Wrap(true), s.TextColor(app.Palette.Get().Ink))
		ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
			icons.Icon("alert-triangle").Style(s.Width(15), s.Height(15), s.TextColor(app.Palette.Get().Warning))
			msg := i18n.T("inbox.notArrived")
			if gate.Unsure {
				msg = i18n.T("inbox.unsure")
			}
			ui.Text(msg).Style(s.FontSize(12), s.Grow(1), s.TextColor(app.Palette.Get().Warning))
			linkButton(app, "inbox-resend:"+gate.ID, i18n.T("inbox.resend"), func() {
				m.resendAsync(gate.ID)
			}, nil)
		})
		if gate.Unsure {
			ui.Text(func() string { return i18n.T("inbox.mayRepeat") }).Style(
				s.FontSize(12), s.TextColor(app.Palette.Get().Muted),
			)
		}
	})
}

func menuView(app *state.App, m *Model, card Card, peek *Peek) {
	keys := []struct {
		label string
		data  string
	}{
		{"1", "1"}, {"2", "2"}, {"3", "3"}, {"4", "4"}, {i18n.T("inbox.menuEnter"), "\r"},
	}
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Wrap(true), s.Align(s.Center)).Children(func() {
		for _, key := range keys {
			k := key
			hovered := ui.NewSignal(false)
			ui.Box().Style(
				s.MinWidth(34), s.Height(30), s.Padding(0, 10), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
				s.Cursor(s.CursorPointer), s.BorderWidth(1), s.BorderColor(app.Palette.Get().Line),
				s.Background(func() s.Color {
					if hovered.Get() {
						return app.Palette.Get().Hover
					}
					return app.Palette.Get().Inset
				}),
			).Key("inbox-menu-" + k.label).Role(ui.RoleButton).Label(k.label).
				OnHover(hovered.Set).
				OnClick(func() { m.pressAsync(peek.TaskID, peek.TabID, k.data) }).Children(func() {
				ui.Text(k.label).Style(s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
			})
		}
		linkButton(app, "inbox-open:"+card.Key, i18n.T("inbox.openTab"), func() { m.OpenTask(card.TaskID) }, nil)
	})
}

func replyField(app *state.App, m *Model, draftKey, busyKey, placeholder string, onSubmit func(string)) {
	sig := m.draftSignal(draftKey)
	var ta *ui.TextAreaElement
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.End)).Children(func() {
		ui.Box().Style(s.Grow(1), s.MinWidth(0)).Children(func() {
			ta = ui.TextArea(sig)
			ta.Lines(1, 6).
				Placeholder(func() string { return placeholder }).
				OnTextKey(func(k ui.TextKey) bool {
					if ta != nil && ta.Valid() && ta.Composing() {
						return false
					}
					if k.Key == ui.KeyEnter && k.Mods == ui.Shift {
						if ta != nil && ta.Valid() {
							start, end := ta.TextSelection()
							ta.ReplaceText(start, end, "\n")
						}
						return true
					}
					if k.Key == ui.KeyEnter && k.Mods == 0 {
						onSubmit(strings.TrimSpace(sig.Peek()))
						return true
					}
					return false
				}).
				Style(
					s.Grow(1), s.MinWidth(0), s.MinHeight(36), s.MaxHeight(140),
					s.Padding(8, 12), s.Radius(10), s.FontSize(13), s.LineHeight(1.4),
					s.TextColor(app.Palette.Get().Ink), s.Background(app.Palette.Get().Inset),
					s.BorderWidth(1), s.BorderColor(app.Palette.Get().Line),
					s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
				).Key("inbox-reply:" + draftKey).
				Label(func() string { return placeholder })
		})
		send := func() {
			if m.Busy.Peek()[busyKey] {
				return
			}
			text := strings.TrimSpace(sig.Peek())
			if text == "" {
				return
			}
			onSubmit(text)
		}
		hovered := ui.NewSignal(false)
		ui.Box().Style(
			s.Width(32), s.Height(32), s.Radius(999), s.Align(s.Center), s.Justify(s.Center),
			s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				pal := app.Palette.Get()
				if strings.TrimSpace(sig.Get()) == "" || m.Busy.Get()[busyKey] {
					return pal.Inset
				}
				if hovered.Get() {
					return pal.AccentHover
				}
				return pal.Accent
			}),
			s.Opacity(func() float32 {
				if m.Busy.Get()[busyKey] {
					return 0.6
				}
				return 1
			}),
		).Key("inbox-send:" + draftKey).Role(ui.RoleButton).Label(func() string { return i18n.T("inbox.send") }).
			Tooltip(func() string { return i18n.T("inbox.send") }).
			OnHover(hovered.Set).OnClick(send).Children(func() {
			icons.Icon("send").Style(
				s.Width(15), s.Height(15),
				s.TextColor(func() s.Color {
					pal := app.Palette.Get()
					if strings.TrimSpace(sig.Get()) == "" || m.Busy.Get()[busyKey] {
						return pal.Subtle
					}
					return pal.Paper
				}),
			)
		})
	})
}

func botPose(t *Task, asks int) avatar.Pose {
	if t == nil {
		return avatar.Idle
	}
	if asks > 0 || (t.RowStatus != nil && t.RowStatus.Kind == "needs-input") {
		return avatar.Waiting
	}
	if t.RowStatus != nil {
		switch t.RowStatus.Kind {
		case "running":
			return avatar.Working
		case "busy":
			if t.RowStatus.Reason != "deleting" {
				return avatar.Working
			}
		case "unseen":
			return avatar.Done
		case "attention":
			if t.RowStatus.Reason == "rate_limited" && !t.RowStatus.AutoResumes {
				return avatar.Failed
			}
			if t.RowStatus.Reason == "rate_limited" {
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

func compactAge(ms float64) string {
	sec := math.Max(0, math.Round(ms/1000))
	if sec < 60 {
		return fmt.Sprintf("%.0fs", sec)
	}
	m := math.Round(sec / 60)
	if m < 60 {
		return fmt.Sprintf("%.0fm", m)
	}
	h := math.Round(m / 60)
	if h < 48 {
		return fmt.Sprintf("%.0fh", h)
	}
	return fmt.Sprintf("%.0fd", math.Round(h/24))
}
