package inbox

import (
	"fmt"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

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
				linkButton(app, "inbox-open:"+card.Key, i18n.T("inbox.openTab"), func() { m.OpenTab(card) }, p.Accent)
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
