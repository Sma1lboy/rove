package chat

import (
	"fmt"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

func entryRow(app *state.App, m *Model, e *Entry) {
	dayDivider(app, e)
	if e.Marker == "compaction" {
		compactionRow(app, e)
		return
	}
	if e.Marker == "interrupted" {
		interruptedRow(app)
		return
	}
	if e.NoticeKind != "" {
		noticeRow(app, e)
		return
	}
	switch e.Role {
	case "live-tool":
		liveToolRow(app, m)
	case "live-compacting":
		ui.Row().Key("chat-live-compacting").Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
			dotsView(app, "chat-compacting-dots", func() string { return i18n.T("chat.compacting") })
			ui.Text(func() string { return i18n.T("chat.compacting") }).Style(
				s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
	case "live-text":
		liveTextRow(app, m)
	case "live-screen":
		screenRow(app, m)
	case "live-ask":
		liveAskRow(app, m)
	case "user":
		hovered := ui.NewSignal(false)
		focused := ui.NewSignal(false)
		bubble := func(bot bool) {
			maxWidth := s.MaxWidth(s.Percent(88))
			padding := s.Padding(8, 16)
			if bot {
				maxWidth = s.MaxWidth(560)
				padding = s.Padding(8, 20)
			}
			ui.Box().Style(
				maxWidth,
				padding,
				s.Radius(12),
				s.Opacity(func() float32 {
					st := e.Unsent.Get()
					if st.Failed {
						return 0.6
					}
					return 1
				}),
				s.Background(func() s.Color {
					if bot {
						return app.Palette.Get().Accent
					}
					return app.Palette.Get().Inset
				}),
			).Children(func() {
				if !bot {
					markdown.Stream(e.Text, e.Done, &m.userMD)
					return
				}
				ui.Text(e.Text).Selectable().Style(
					s.FontSize(bodySize(app)), s.LineHeight(1.5),
					s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
				)
			})
		}
		ui.Column().Style(s.Width(s.Fill), s.Position(s.Relative)).OnHover(hovered.Set).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.Align(s.End), s.Gap(4)).Children(func() {
				ui.Show(func() bool { return e.Text.Get() != "" }, func() {
					ui.Show(func() bool { return selectedChatsAsBot(app) }, func() { bubble(true) }, func() { bubble(false) })
				}, func() {})
				attachmentPreviews(app, m, e, true)
				ui.Show(func() bool { return e.Unsent.Get().Pending }, func() {
					dotsView(app, "chat-sending:"+e.Key, func() string { return i18n.T("chat.sendingDots") })
				}, func() {})
				ui.Show(func() bool { return e.Unsent.Get().Failed }, func() {
					unsentActions(app, m, e)
				}, func() {})
			})
			entryActions(app, m, e, hovered, focused)
		})
	case "system":
		if line, ok := modelFailureLine(e.Text.Peek()); ok && len(e.Tools.Peek()) == 0 {
			ui.Text(line).Tooltip(e.Text.Peek()).Style(
				s.FontSize(metaSize(app)), s.LineHeight(1.5), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			return
		}
		ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
			ui.Text(func() string { return i18n.T("chat.systemLabel") }).Style(
				s.FontSize(metaSize(app)), s.FontWeight(s.Medium),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			ui.Text(e.Text).Selectable().Style(
				s.FontSize(metaSize(app)), s.LineHeight(1.5),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
	default:
		hovered := ui.NewSignal(false)
		focused := ui.NewSignal(false)
		ui.Column().Style(s.Width(s.Fill), s.Position(s.Relative)).OnHover(hovered.Set).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
				markdown.Stream(e.Text, e.Done, &m.md)
				attachmentPreviews(app, m, e, false)
				toolsSection(app, m, e)
			})
			entryActions(app, m, e, hovered, focused)
		})
	}
}

func entryActions(app *state.App, m *Model, e *Entry, hovered, focused *ui.Signal[bool]) {
	ui.Show(func() bool { return e.Text.Get() != "" && e.Role != "system" && (e.Role != "user" || m.canRewind()) }, func() {
		action := func(iconName, labelKey, key string, run func(), disabled func() bool) {
			buttonHover := ui.NewSignal(false)
			label := func() string { return i18n.T(labelKey) }
			b := ui.Button("").Key("chat-action-" + key + ":" + e.Key).Label(label).Tooltip(label).
				OnHover(buttonHover.Set).
				OnFocus(func(on bool) {
					if on {
						focused.Set(true)
					}
				})
			if disabled != nil {
				b.Disabled(disabled)
			}
			b.
				OnClick(run).
				Style(
					s.Width(28), s.Height(28), s.Radius(999), s.Padding(0), s.BorderWidth(0),
					s.Background(func() s.Color {
						if buttonHover.Get() {
							return app.Palette.Get().Hover
						}
						return s.Transparent
					}),
				).Children(func() {
				icons.Icon(iconName).Style(
					s.Width(14), s.Height(14),
					s.TextColor(func() s.Color {
						if buttonHover.Get() {
							return app.Palette.Get().Ink
						}
						return app.Palette.Get().Subtle
					}),
				)
			})
		}
		anchor := s.Left(0)
		if e.Role == "user" {
			anchor = s.Right(0)
		}
		ui.Row().Key("chat-actions:"+e.Key).Style(
			s.Position(s.Absolute), anchor, s.Bottom(-24), s.Align(s.Center),
			s.Opacity(func() float32 {
				if hovered.Get() || focused.Get() {
					return 1
				}
				return 0
			}),
		).Children(func() {
			action("copy", "chat.copy", "copy", func() {
				if c := ui.Current(); c != nil {
					c.WriteClipboard(e.Text.Peek())
				}
			}, nil)
			action("reply", "chat.quote", "quote", func() { m.QuoteEntry(e.Key) }, nil)
			ui.Show(func() bool { return m.canRewind() && e.Role == "user" && e.Ref != "" }, func() {
				action("history", "chat.rewind.act", "rewind", func() { m.OpenRewind(e) }, nil)
			}, func() {})
			ui.Show(func() bool { return m.canRewind() && e.ForkRef != nil && e.ForkRef.Get() != "" }, func() {
				action("git-fork", "rewind.fork", "fork", func() { m.ForkEntry(e) }, nil)
			}, func() {})
		})
	}, func() {})
}

func unsentActions(app *state.App, m *Model, e *Entry) {
	link := func(label, key string, run func()) {
		hovered := ui.NewSignal(false)
		ui.Button(label).Key(key).Label(label).OnClick(run).OnHover(hovered.Set).Style(
			s.Height(18), s.MinHeight(0), s.Padding(0), s.BorderWidth(0),
			s.Background(s.Transparent),
			s.FontSize(metaSize(app)), s.FontWeight(s.Regular), s.LineHeight(1.3),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if hovered.Get() {
					return p.Accent
				}
				return p.Accent.Mix(p.Ink, 0.15)
			}),
			s.Hover(s.Underline(true)),
		)
	}
	ui.Row().Key("chat-unsent:"+e.Key).Style(
		s.Width(s.Fill), s.MarginTop(4), s.Justify(s.End), s.Align(s.Center), s.Gap(8),
	).Children(func() {
		ui.Text(func() string {
			st := e.Unsent.Get()
			if st.Uncertain {
				return i18n.T("chat.unsure")
			}
			if st.Reason != "" {
				return st.Reason
			}
			return i18n.T("chat.notArrived")
		}).Style(
			s.FontSize(metaSize(app)), s.LineHeight(1.3), s.Grow(1), s.TextAlign(s.End),
			s.TextColor(func() s.Color { return app.Palette.Get().Error }),
		)
		link(i18n.T("chat.resend"), "chat-unsent-resend:"+e.Key, func() { m.RetryUnsent(e.Key) })
		link(i18n.T("chat.edit"), "chat-unsent-edit:"+e.Key, func() { m.EditUnsent(e.Key) })
		link(i18n.T("chat.remove"), "chat-unsent-remove:"+e.Key, func() { m.RemoveUnsent(e.Key) })
	})
	ui.Show(func() bool { return e.Unsent.Get().Uncertain && m.nowTime().UnixMilli()-e.at > 10*60*1000 }, func() {
		ui.Text(i18n.T("chat.mayRepeat")).Style(
			s.Width(s.Fill), s.FontSize(metaSize(app)), s.TextAlign(s.End),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	}, func() {})
}

func dotsView(app *state.App, key string, label func() string) {
	phase := ui.NewSignal(0)
	tick := startUITicker(120*time.Millisecond, func() { phase.Set((phase.Peek() + 1) % 4) })
	ui.OnCleanup(tick.Close)
	ui.Row().Key(key).Label(label).Style(s.Width(18), s.Height(12), s.Gap(2), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
		for i := range 3 {
			idx := i
			ui.Box().Style(
				s.Width(3), s.Height(3), s.Radius(999),
				s.Background(func() s.Color { return app.Palette.Get().Accent }),
				s.Opacity(func() float32 {
					if (phase.Get()+3)%3 == idx {
						return 1
					}
					return 0.3
				}),
			)
		}
	})
}

func compactionRow(app *state.App, e *Entry) {
	text := i18n.T("chat.compacted")
	if e.TokensBefore != nil {
		text = fmt.Sprintf(i18n.T("chat.compactedFrom"), compactTokens(*e.TokensBefore))
	}
	if when := clockLabel(app, e.Timestamp); when != "" {
		text += " · " + when
	}
	line := func() {
		ui.Box().Style(s.Grow(1), s.Height(1), s.Background(func() s.Color { return app.Palette.Get().Line }))
	}
	ui.Row().Key("chat-compaction:"+e.Key).Style(
		s.Width(s.Fill), s.Padding(6, 0), s.Gap(8), s.Align(s.Center),
	).Children(func() {
		line()
		ui.Text(text).Style(
			s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		line()
	})
}

func interruptedRow(app *state.App) {
	ui.Text(i18n.T("chat.interrupted")).Style(
		s.FontSize(metaSize(app)), s.Padding(4, 0),
		s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
	)
}

func noticeLabel(app *state.App, kind string) string {
	what, ok := strings.CutPrefix(kind, "rove:")
	if !ok {
		return kind
	}
	what, from, _ := strings.Cut(what, ":")
	switch what {
	case "peer":
		who := i18n.T("chat.anotherSession")
		for _, t := range app.Tasks.Get() {
			if t.ID == from {
				who = t.Name()
			}
		}
		return fmt.Sprintf(i18n.T("chat.fromPeer"), who)
	case "report":
		return i18n.T("chat.roveReport")
	case "worker":
		return i18n.T("chat.roveWorker")
	case "gate":
		return i18n.T("chat.roveAnswer")
	case "routine":
		return i18n.T("chat.roveRoutine")
	}
	return i18n.T("chat.skipped")
}

func noticeColor(app *state.App, status string) s.Color {
	p := app.Palette.Get()
	low := strings.ToLower(status)
	for _, w := range []string{"fail", "error", "kill", "cancel"} {
		if strings.Contains(low, w) {
			return p.Error
		}
	}
	for _, w := range []string{"complete", "success", "succeeded", "done", "pass"} {
		if strings.Contains(low, w) {
			return p.Success
		}
	}
	return p.Warning
}

func noticeRow(app *state.App, e *Entry) {
	more := e.NoticeDetails != "" && e.NoticeDetails != e.NoticeSummary
	mono := func(color func() s.Color) []s.Attr {
		return []s.Attr{s.Font("monospace"), s.FontSize(metaSize(app)), s.TextColor(color)}
	}
	muted := func() s.Color { return app.Palette.Get().Muted }
	ui.Column().Key("chat-notice:"+e.Key).Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
		ui.Button("").Key("chat-notice-toggle:"+e.Key).
			Label(func() string { return noticeLabel(app, e.NoticeKind) + " " + e.NoticeSummary }).
			OnClick(func() {
				if app.HoldPlace != nil {
					app.HoldPlace()
				}
				e.NoticeOpen.Set(!e.NoticeOpen.Peek())
			}).
			Style(s.Width(s.Fill), s.MinHeight(24), s.Padding(0), s.Gap(6), s.BorderWidth(0), s.Background(s.Transparent), s.Align(s.Center)).
			Children(func() {
				if more {
					ui.Text(func() string {
						if e.NoticeOpen.Get() {
							return "▾"
						}
						return "▸"
					}).Style(mono(muted)...)
				}
				ui.Text(func() string { return noticeLabel(app, e.NoticeKind) }).Style(mono(muted)...)
				if e.NoticeStatus != "" {
					ui.Text(e.NoticeStatus).Style(mono(func() s.Color { return noticeColor(app, e.NoticeStatus) })...)
				}
				ui.Text(e.NoticeSummary).Style(append(mono(func() s.Color { return app.Palette.Get().Ink }), s.Grow(1), s.MinWidth(0), s.SingleLine(true))...)
				if when := clockLabel(app, e.Timestamp); when != "" {
					ui.Text(when).Style(mono(func() s.Color { return app.Palette.Get().Subtle })...)
				}
			})
		if more {
			ui.Show(e.NoticeOpen.Get, func() {
				ui.Text(e.NoticeDetails).Selectable().Style(append(mono(muted), s.LineHeight(1.45), s.Wrap(true))...)
			}, func() {})
		}
	})
}

func clockLabel(app *state.App, stamp string) string {
	t, err := time.Parse(time.RFC3339Nano, stamp)
	if err != nil {
		t, err = time.Parse(time.RFC3339, stamp)
	}
	if err != nil {
		return ""
	}
	return t.Local().Format("15:04")
}
