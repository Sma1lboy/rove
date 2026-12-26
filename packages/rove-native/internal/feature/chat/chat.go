package chat

import (
	"fmt"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

var (
	modelsMu sync.Mutex
	models   = map[*state.App]*Model{}
)

func modelFor(app *state.App, r *feature.Registry) *Model {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	m := models[app]
	if m == nil {
		m = New(app)
		models[app] = m
	}
	m.registry = r
	return m
}

func View(app *state.App, r *feature.Registry) {
	view(app, modelFor(app, r), true)
}

func view(app *state.App, m *Model, watchSelection bool) {
	if c := ui.Current(); c != nil {
		m.ctx = c
		app.Attach(c)
		active := c.WindowActive()
		ui.Watch(func() bool { return active.Get() }, func(on, prev bool) {
			if on && !prev {
				checkDayClock(app)
			}
		})
	}
	ui.WatchFunc(func() theme.Palettes { return app.Palettes.Get() }, func(pals, _ theme.Palettes) {
		m.applyPalettes(pals)
	}, func(a, b theme.Palettes) bool { return a == b })
	ui.Watch(func() float64 { return app.Prefs.Get().UIFontSize }, func(_, _ float64) {
		m.setMarkdownTheme()
		m.themeGen.Set(m.themeGen.Peek() + 1)
	})
	if watchSelection {
		ui.Watch(app.Selected.Get, func(id, prev string) {
			m.Select(id)
			m.focusInput()
		})
	}
	ui.Column().Style(
		s.Width(s.Fill), s.Height(s.Fill), s.Grow(1), s.MinHeight(0),
		s.Background(s.Palette.Background),
	).Children(func() {
		ui.Show(func() bool { return app.Selected.Get() != "" }, func() {
			panel(app, m)
		}, func() {
			emptyState(app)
		})
		chatDialogs(app, m)
	})
}

func panel(app *state.App, m *Model) {
	m.setMarkdownTheme()
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Background(s.Palette.Background),
	).Children(func() {
		thread(app, m)
		ui.Show(func() bool { return m.Live.Get().LiveErr != "" }, func() {
			ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center)).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.MaxWidth(768)).Children(func() {
					ui.Text(func() string { return i18n.T("chat.liveUnavailable") + m.Live.Get().LiveErr }).Style(
						s.FontSize(metaSize(app)), s.Padding(4, 12),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
			})
		}, func() {})
		ui.Show(func() bool { return m.liveStatusVisible() }, func() {
			ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center)).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.MaxWidth(768), s.Padding(2, 12, 4, 12)).Children(func() {
					liveStatusRow(app, m)
				})
			})
		}, func() {})
		ui.Show(func() bool { return composerVisible(app) }, func() {
			composer(app, m)
		}, func() {})
	})
}

func composerVisible(app *state.App) bool {
	t, ok := selectedTask(app)
	if !ok {
		return true
	}
	if t.Engine == nil {
		return false
	}
	id := strings.TrimSpace(t.Engine.ID)
	if id == "" {
		return false
	}
	if strings.EqualFold(id, "generic") || strings.EqualFold(strings.TrimSpace(t.Engine.Name), "generic") {
		return false
	}
	return true
}

func selectedTask(app *state.App) (bridge.TaskRow, bool) {
	return app.SelectedTask()
}

func selectedChatsAsBot(app *state.App) bool {
	t, ok := selectedTask(app)
	return ok && (t.Connector == "bot" || t.Connector == "bot-chat")
}

func slug(text string) string {
	var b strings.Builder
	dash := false
	for _, r := range strings.ToLower(text) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			dash = false
			continue
		}
		if !dash && b.Len() > 0 {
			b.WriteByte('-')
			dash = true
		}
	}
	return strings.TrimRight(b.String(), "-")
}

func thread(app *state.App, m *Model) {
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Show(func() bool { return m.SubErr.Get() != "" }, func() {
			ui.Row().Key("chat-sub-error").Style(
				s.Width(s.Fill), s.Padding(8, 12), s.Gap(8), s.Align(s.Center),
			).Children(func() {
				ui.Show(func() bool { return m.SubRetrying.Get() }, func() {
					ui.Spinner()
				}, func() {})
				ui.Text(func() string {
					msg := i18n.T("chat.subscribeFailed")
					if m.SubRetrying.Get() {
						msg = i18n.T("chat.subscribeRetrying")
					}
					if e := m.SubErr.Get(); e != "" {
						msg += e
					}
					return msg
				}).Style(
					s.FontSize(metaSize(app)), s.Grow(1),
					s.TextColor(func() s.Color { return app.Palette.Get().Error }),
				)
				ui.Show(func() bool { return !m.SubRetrying.Get() }, func() {
					ui.Button(func() string { return i18n.T("chat.retry") }).Key("chat-sub-retry").OnClick(m.Resubscribe).
						Style(s.FontSize(metaSize(app)), s.FontWeight(s.Medium), s.Height(28), s.Padding(0, 12), s.Radius(8))
				}, func() {})
			})
		}, func() {})
		ui.Show(func() bool { return m.Older.Get() != "" && (m.OlderStalled.Get() || m.OlderTop.Get()) }, func() {
			ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center)).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.MaxWidth(768), s.Padding(8, 12)).Children(func() {
					ui.Button(func() string { return i18n.T("chat.loadOlder") }).Key("chat-load-older").OnClick(m.LoadOlder).
						Style(s.FontSize(metaSize(app)), s.FontWeight(s.Medium), s.Height(28), s.Padding(0, 12), s.Radius(8))
				})
			})
		}, func() {})
		ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			ui.Show(func() bool { return m.Status.Get() == StatusReady && len(m.Entries.Get()) > 0 }, func() {
				threadList(app, m)
			}, func() {})
			ui.Show(func() bool { return m.Status.Get() == StatusReady && len(m.Entries.Get()) == 0 }, func() {
				noteView(app, func() string { return i18n.T("chat.noTranscript") })
			}, func() {})
			ui.Show(func() bool { return m.Status.Get() == StatusLoading }, func() {
				ui.Column().Style(s.Grow(1), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
					ui.Spinner()
				})
			}, func() {})
			ui.Show(func() bool { return m.Status.Get() == StatusEmpty }, func() {
				noteView(app, func() string { return i18n.T("chat.noTranscript") })
			}, func() {})
			ui.Show(func() bool { return m.Status.Get() == StatusTerminal }, func() {
				terminalView(app, m)
			}, func() {})
			ui.Show(func() bool { return m.Status.Get() == StatusError }, func() {
				ui.Row().Style(s.Grow(1), s.Width(s.Fill), s.Justify(s.Center)).Children(func() {
					ui.Column().Style(s.Width(s.Fill), s.MaxWidth(768), s.Padding(0, 12)).Children(func() {
						ui.Text(func() string {
							msg := i18n.T("chat.loadFailed")
							if e := m.ErrMsg.Get(); e != "" {
								msg += e
							}
							return msg
						}).Style(s.FontSize(metaSize(app)), s.Padding(8, 0), s.TextColor(func() s.Color { return app.Palette.Get().Error }))
						ui.Row().Style(s.Padding(8, 0)).Children(func() {
							ui.Button(func() string { return i18n.T("chat.retry") }).Key("chat-retry").OnClick(m.Retry).
								Style(s.FontSize(metaSize(app)), s.FontWeight(s.Medium), s.Height(28), s.Padding(0, 12), s.Radius(8))
						})
					})
				})
			}, func() {})
		})
	})
}

func noteView(app *state.App, label func() string) {
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Align(s.Center), s.Justify(s.End)).Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.MaxWidth(768)).Children(func() {
			ui.Text(label).Style(
				s.FontSize(metaSize(app)), s.Padding(8, 12),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		})
	})
}

func terminalView(app *state.App, m *Model) {
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Text(func() string { return i18n.T("chat.terminalNoHistory") }).Style(
			s.FontSize(metaSize(app)), s.Padding(8, 12),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		ui.ScrollView().Style(
			s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(0, 12, 12, 12),
		).Children(func() {
			ui.Text(func() string { return strings.Join(m.Terminal.Get(), "\n") }).Selectable().Style(
				s.Font("monospace"), s.FontSize(metaSize(app)), s.LineHeight(1.45),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
	})
}

func threadList(app *state.App, m *Model) {
	var previous *ui.ListElement[*Entry, string]
	ui.DynamicOn(m.themeGen.Get, func(int) {
		first, last := 0, 0
		preserve := false
		if previous != nil && previous.Valid() && !previous.AtEnd() {
			first, last = previous.Visible()
			preserve = last > first
		}
		var list *ui.ListElement[*Entry, string]
		canOlder := func() *session {
			session := m.current()
			if session == nil || session.older == "" || session.loadingOlder || session.olderStalled {
				return nil
			}
			return session
		}
		probe := false
		holder := ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill))
		holder.OnScroll(func(ev ui.ScrollEvent) bool {
			if list != nil {
				f, _ := list.Visible()
				atTop := f == 0 && canOlder() != nil
				if atTop != m.OlderTop.Peek() {
					m.OlderTop.Set(atTop)
				}
			}
			_, dy := ev.Distance()
			if dy >= 0 || probe || canOlder() == nil {
				return false
			}
			probe = true
			frames := 0
			ui.OnFrame(func(ui.Frame) bool {
				frames++
				if frames < 2 {
					return true
				}
				if canOlder() != nil && list != nil {
					if f, _ := list.Visible(); f == 0 {
						m.LoadOlder()
					}
				}
				probe = false
				return false
			})
			return false
		})
		ss := searchFor(m)
		holder.Children(func() {
			list = ui.List(m.Entries, func(e *Entry) string { return e.Key }, func(e *Entry, _ ui.ListRow) {
				ui.Column().Style(s.Width(s.Fill), s.Align(s.Center)).Children(func() {
					ui.Column().Style(
						s.Width(s.Fill), s.MaxWidth(768), s.Radius(8),
						s.Background(func() s.Color {
							if ss.focus.Get() == e.Key {
								return app.Palette.Get().Accent.Alpha(0.14)
							}
							return s.Transparent
						}),
					).Children(func() {
						entryRow(app, m, e)
					})
				})
			}).RowStyle(s.Padding(2, 0)).Style(
				s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
				s.Padding(13, 12, 16, 12), s.Gap(16),
			).FollowEnd().FollowAnimation(ui.Smooth)
			previous = list
			app.HoldPlace = func() {
				if list != nil && list.Valid() {
					list.HoldPlace()
				}
			}
			if preserve {
				list.ScrollTo(first, s.Start)
			}
			if idx := ss.scrollIndex.Peek(); idx >= 0 {
				ui.AfterFrame(func() {
					if list != nil && list.Valid() {
						list.ScrollTo(idx, s.Center)
					}
					ss.scrollIndex.Set(-1)
				})
			}
		})
		ui.Watch(ss.scrollIndex.Get, func(idx, prev int) {
			if idx < 0 || idx == prev {
				return
			}
			if list != nil && list.Valid() {
				list.ScrollTo(idx, s.Center)
			}
			ss.scrollIndex.Set(-1)
		})
		frames := 0
		ui.OnFrame(func(ui.Frame) bool {
			frames++
			if frames < 2 {
				return true
			}
			if canOlder() != nil && list.ContentHeight() > 0 {
				f, l := list.Visible()
				if f == 0 && l >= len(m.Entries.Peek()) {
					m.LoadOlder()
				}
			}
			return false
		})
	})
}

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
	case "live-text":
		liveTextRow(app, m)
	case "live-ask":
		liveAskRow(app, m)
	case "user":
		hovered := ui.NewSignal(false)
		focused := ui.NewSignal(false)
		bubble := func(bot bool) {
			maxWidth := s.Percent(88)
			padding := s.Padding(8, 16)
			if bot {
				maxWidth = s.Percent(80)
				padding = s.Padding(8, 20)
			}
			ui.Box().Style(
				s.MaxWidth(maxWidth),
				padding,
				s.Radius(12),
				s.Opacity(func() float32 {
					st := e.Unsent.Get()
					if st.Pending || st.Failed {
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
				ui.Text(e.Text).Selectable().Style(
					s.FontSize(bodySize(app)), s.LineHeight(1.5),
					s.TextColor(func() s.Color {
						if bot {
							return app.Palette.Get().Paper
						}
						return app.Palette.Get().Ink
					}),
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
				ui.Show(func() bool { return e.Thought.Get() != "" && !e.Done.Get() }, func() {
					thinkingRow(app, e)
				}, func() {})
				markdown.Stream(e.Text, e.Done, &m.md)
				attachmentPreviews(app, m, e, false)
				toolsSection(app, m, e)
			})
			entryActions(app, m, e, hovered, focused)
		})
	}
}

func entryActions(app *state.App, m *Model, e *Entry, hovered, focused *ui.Signal[bool]) {
	ui.Show(func() bool { return e.Text.Get() != "" && e.Role != "system" }, func() {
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
					s.Width(24), s.Height(24), s.Radius(999), s.Padding(0), s.BorderWidth(0),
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
			s.Position(s.Absolute), anchor, s.Bottom(-22), s.Gap(2), s.Align(s.Center),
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
			ui.Show(func() bool { return e.Role == "user" && e.Ref != "" }, func() {
				action("history", "chat.rewind.act", "rewind", func() { m.OpenRewind(e) }, func() bool { return m.Rewind.busy.Get() })
			}, func() {})
			ui.Show(func() bool { return e.ForkRef != nil && e.ForkRef.Get() != "" }, func() {
				action("git-fork", "chat.fork", "fork", func() { m.ForkEntry(e) }, func() bool { return m.Forking.Get() })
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
}

func (m *Model) QuoteEntry(key string) {
	e := m.entryByKey(key)
	if e == nil {
		return
	}
	quote := replyQuote(e.Text.Peek())
	if quote == "" {
		return
	}
	s := m.current()
	if s == nil {
		return
	}
	live := m.Draft.Peek()
	if s.id != m.taskID {
		live = s.draft
	}
	typed := strings.TrimRight(live, "\n ")
	if typed == "" {
		m.SetDraft(quote)
	} else {
		m.SetDraft(typed + "\n\n" + quote)
	}
	m.focusInput()
}

func (m *Model) entryByKey(key string) *Entry {
	for _, e := range m.Entries.Peek() {
		if e.Key == key {
			return e
		}
	}
	return nil
}

func replyQuote(text string) string {
	lines := strings.Split(text, "\n")
	for len(lines) > 0 && strings.TrimRight(lines[0], " \t\r") == "" {
		lines = lines[1:]
	}
	for len(lines) > 0 && strings.TrimRight(lines[len(lines)-1], " \t\r") == "" {
		lines = lines[:len(lines)-1]
	}
	if len(lines) == 0 {
		return ""
	}
	quoted := make([]string, len(lines))
	for i, line := range lines {
		line = strings.TrimRight(line, " \t\r")
		if line == "" {
			quoted[i] = ">"
		} else {
			quoted[i] = "> " + line
		}
	}
	return strings.Join(quoted, "\n") + "\n\n"
}

func firstLine(text string) string {
	for _, line := range strings.Split(text, "\n") {
		if trimmed := strings.TrimSpace(line); trimmed != "" {
			return trimmed
		}
	}
	return strings.TrimSpace(text)
}

func thinkingRow(app *state.App, e *Entry) {
	open := ui.NewSignal(false)
	ui.Watch(open.Get, func(v, prev bool) {
		if v != prev && app.HoldPlace != nil {
			app.HoldPlace()
		}
	})
	co := ui.CollapsibleBase(open)
	co.Trigger.Key("chat-thinking:"+e.Key).Label(func() string { return i18n.T("chat.thinking") }).Style(
		s.Width(s.Fill), s.MinHeight(24), s.Gap(6), s.Align(s.Center), s.Padding(0),
	).Children(func() {
		ui.Text(func() string {
			if open.Get() {
				return "▾"
			}
			return "▸"
		}).Style(s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
		ui.Text(func() string { return i18n.T("chat.thinking") }).Style(
			s.FontSize(metaSize(app)), s.FontWeight(s.Medium),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Text(func() string { return firstLine(e.Thought.Get()) }).Style(
			s.Font("monospace"), s.FontSize(metaSize(app)), s.Italic(true), s.SingleLine(true), s.Grow(1),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	})
	co.Panel(func(panel ui.Element) {
		panel.Style(s.Width(s.Fill), s.Padding(4, 0, 4, 16))
		ui.Text(func() string { return e.Thought.Get() }).Selectable().Style(
			s.Font("monospace"), s.FontSize(metaSize(app)), s.LineHeight(1.45), s.Italic(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	})
}

func toolsSignature(tools []Tool) string {
	var b strings.Builder
	for _, t := range tools {
		fmt.Fprintf(&b, "%s|%s|%s|%t|%t|%t|%d;", t.CallID, t.Name, t.Summary, t.Running, t.Failed, t.Declined, len(t.Output))
	}
	return b.String()
}

func foldedSteps(count, tail int) int {
	if count < 2 {
		return 0
	}
	if tail == 0 {
		return count
	}
	if count-tail > 1 {
		return count - tail
	}
	return 0
}

func toolTail(m *Model, e *Entry) int {
	lv := m.Live.Get()
	if lv.Live == nil || !lv.Live.Working {
		return 0
	}
	s := m.current()
	if s == nil {
		return 0
	}
	lastUser := -1
	for _, b := range s.baseEntries {
		if b.Role == "user" {
			lastUser = b.Index
		}
	}
	if lastUser < 0 || e.Index > lastUser {
		return 3
	}
	return 0
}

func renderToolItem(app *state.App, m *Model, t Tool) {
	data := feature.ToolData{
		CallID:   t.CallID,
		Name:     t.Name,
		Summary:  t.Summary,
		Input:    t.Input,
		Output:   t.Output,
		Failed:   t.Failed,
		Declined: t.Declined,
		Running:  t.Running,
		At:       t.At,
	}
	if m.registry != nil {
		if renderer, ok := m.registry.Tool(t.Name); ok {
			renderer.View(app, data)
			return
		}
	}
	toolRow(app, data)
}

func toolsSection(app *state.App, m *Model, e *Entry) {
	ui.DynamicOn(func() string {
		return toolsSignature(e.Tools.Get()) + "|" + strconv.Itoa(toolTail(m, e))
	}, func(string) {
		tools := e.Tools.Peek()
		if len(tools) == 0 {
			return
		}
		folded := foldedSteps(len(tools), toolTail(m, e))
		ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
			if folded > 0 {
				toolsFold(app, m, e, tools[:folded], folded < len(tools))
			}
			for _, t := range tools[folded:] {
				renderToolItem(app, m, t)
			}
		})
	})
}

func toolsFold(app *state.App, m *Model, e *Entry, tools []Tool, earlier bool) {
	open := ui.NewSignal(false)
	ui.Column().Style(s.Width(s.Fill), s.Gap(0)).Children(func() {
		toolsFoldBody(app, m, e, tools, earlier, open)
	})
}

func toolsFoldBody(app *state.App, m *Model, e *Entry, tools []Tool, earlier bool, open *ui.Signal[bool]) {
	ui.Watch(open.Get, func(v, prev bool) {
		if v != prev && app.HoldPlace != nil {
			app.HoldPlace()
		}
	})
	bad := 0
	for _, t := range tools {
		if t.Failed && !t.Declined {
			bad++
		}
	}
	summary := func() string {
		if earlier {
			return fmt.Sprintf(i18n.T("chat.toolsEarlier"), len(tools))
		}
		return fmt.Sprintf(i18n.T("chat.toolsCount"), len(tools))
	}
	label := func() string {
		if bad > 0 {
			return summary() + " " + fmt.Sprintf(i18n.T("chat.toolsFailed"), bad)
		}
		return summary()
	}
	co := ui.CollapsibleBase(open)
	co.Trigger.Key("chat-tools:"+e.Key).Label(label).Style(
		s.Width(s.Fill), s.MinHeight(28), s.Gap(8), s.Align(s.Center), s.Padding(0),
		s.MarginTop(4),
	).Children(func() {
		icons.Icon("chevron-right").Style(
			s.Width(13), s.Height(13),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			s.Dynamic(func() s.Attr {
				if open.Get() {
					return s.Rotate(90)
				}
				return s.Attr{}
			}),
		)
		ui.Row().Style(s.Gap(6), s.Align(s.Center)).Children(func() {
			ui.Text(summary).Style(
				s.Font("monospace"), s.FontSize(metaSize(app)),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
			if bad > 0 {
				ui.Text(fmt.Sprintf(i18n.T("chat.toolsFailed"), bad)).Style(
					s.Font("monospace"), s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Error }),
				)
			}
		})
	})
	co.Panel(func(panel ui.Element) {
		panel.Style(s.Width(s.Fill), s.Padding(0, 0, 4, 24), s.Gap(2))
		for _, t := range tools {
			renderToolItem(app, m, t)
		}
	})
}

func dotsView(app *state.App, key string, label func() string) {
	phase := ui.NewSignal(0)
	tick := startUITicker(120*time.Millisecond, func() { phase.Set((phase.Peek() + 1) % 4) })
	ui.OnCleanup(tick.Close)
	ui.Row().Key(key).Label(label).Style(s.Width(18), s.Height(12), s.Gap(2), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
		for i := range 3 {
			idx := i
			ui.Box().Style(
				s.Width(4), s.Height(4), s.Radius(999),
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

func toolRow(app *state.App, t feature.ToolData) {
	ui.Row().Key("tool-row:"+t.CallID).Style(s.Width(s.Fill), s.MinHeight(28), s.Gap(8), s.Align(s.Center)).Children(func() {
		if t.Running {
			dotsView(app, "tool-dots:"+t.CallID, func() string { return t.Name })
		} else {
			ui.Box().Style(
				s.Width(6), s.Height(6), s.Radius(999),
				s.Background(func() s.Color {
					p := app.Palette.Get()
					switch {
					case t.Failed:
						return p.Error
					case t.Declined:
						return p.Subtle
					default:
						return p.Muted
					}
				}),
			)
		}
		ui.Text(t.Name).Style(
			s.Font("monospace"), s.FontSize(metaSize(app)), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		if t.Summary != "" {
			ui.Text(t.Summary).Style(
				s.Font("monospace"), s.FontSize(metaSize(app)), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		}
		if t.Failed {
			ui.Text(func() string { return i18n.T("chat.failed") }).Style(
				s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Error }),
			)
		} else if t.Declined {
			ui.Text(func() string { return i18n.T("chat.declined") }).Style(
				s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}
	})
}

func liveTextRow(app *state.App, m *Model) {
	ui.Column().Style(s.Width(s.Fill)).Children(func() {
		markdown.View(func() string {
			_ = m.Live.Get()
			_ = m.Entries.Get()
			return m.liveTextFor(m.current())
		}, &m.md)
	})
}

var askBestSuffix = regexp.MustCompile(`\s*[(（](?:recommended|推荐)[)）]\s*$`)

func askOptionLabel(label string) (string, bool) {
	if loc := askBestSuffix.FindStringIndex(label); loc != nil {
		if text := strings.TrimSpace(label[:loc[0]]); text != "" {
			return text, true
		}
	}
	return label, false
}

func hasDenyOption(ask *bridge.LiveAsk) bool {
	for _, option := range ask.Options {
		if option.Key == "deny" {
			return true
		}
	}
	return false
}

func liveAskRow(app *state.App, m *Model) {
	lv := m.Live.Get()
	if lv.Live == nil || lv.Live.Ask == nil {
		return
	}
	ask := lv.Live.Ask
	id := ask.ID
	pending := func() bool {
		cur := m.Live.Get()
		return cur.AnswerPending || cur.Live == nil || cur.Live.Ask == nil || cur.Live.Ask.ID != id
	}
	ui.Column().Key("chat-ask:"+id).Style(
		s.Width(s.Fill), s.MarginTop(12), s.Gap(4), s.Padding(8), s.Radius(12),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Align(s.Start)).Children(func() {
			ui.Box().Style(s.Grow(1), s.Padding(4, 8, 2, 8)).Children(func() {
				ui.Text(ask.Title).Style(
					s.FontSize(bodySize(app)), s.FontWeight(s.Semibold), s.LineHeight(1.4),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			})
			ui.Show(func() bool { return m.Live.Get().AnswerPending }, func() {
				ui.Spinner().Label(func() string { return i18n.T("chat.askSending") })
			}, func() {})
			if !hasDenyOption(ask) {
				skipHover := ui.NewSignal(false)
				ui.Button("").Key("chat-ask-skip:"+id).Label(i18n.T("chat.askSkip")).
					Tooltip(i18n.T("chat.askSkip")).
					Disabled(pending).
					OnHover(skipHover.Set).
					OnClick(func() { m.AnswerAsk(id, "deny") }).
					Style(s.Width(24), s.Height(24), s.Padding(0), s.Radius(999), s.BorderWidth(0),
						s.Background(func() s.Color {
							if skipHover.Get() {
								return app.Palette.Get().Hover
							}
							return s.Transparent
						}),
					).Children(func() {
					icons.Icon("close").Style(
						s.Width(14), s.Height(14),
						s.TextColor(func() s.Color {
							if skipHover.Get() {
								return app.Palette.Get().Ink
							}
							return app.Palette.Get().Muted
						}),
					)
				})
			}
		})
		if len(ask.Steps) > 0 {
			ui.Row().Style(
				s.Width(s.Fill), s.Gap(2), s.Padding(4), s.Radius(12), s.Align(s.Center),
				s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				s.Background(func() s.Color { return app.Palette.Get().Inset }),
			).Children(func() {
				for i, step := range ask.Steps {
					index := i
					current := step.Current
					label := step.Label
					if step.Done {
						label = "✓ " + label
					}
					el := ui.Button(label).Key(fmt.Sprintf("chat-ask-step:%s:%d", id, index)).Label(label).
						Disabled(pending).
						OnClick(func() { m.AnswerAsk(id, fmt.Sprintf("step:%d", index)) }).
						Style(s.FontSize(metaSize(app)), s.FontWeight(s.Medium), s.Height(24), s.Padding(0, 12), s.Radius(8),
							s.Background(func() s.Color {
								if current {
									return app.Palette.Get().Menu
								}
								return s.Transparent
							}),
							s.TextColor(func() s.Color {
								if current {
									return app.Palette.Get().Ink
								}
								return app.Palette.Get().Muted
							}),
						)
					el.Tooltip(label)
				}
			})
		}
		if len(ask.Body) > 0 {
			ui.Text(strings.Join(ask.Body, "\n")).Selectable().Style(
				s.Font("monospace"), s.FontSize(metaSize(app)), s.LineHeight(1.45), s.Padding(0, 8, 4, 8),
				s.MaxHeight(160), s.Overflow(s.Scroll),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
		ui.Show(func() bool { return m.Live.Get().AnswerErr != "" }, func() {
			ui.Text(func() string { return fmt.Sprintf(i18n.T("chat.askFailed"), m.Live.Get().AnswerErr) }).Style(
				s.FontSize(metaSize(app)), s.Padding(0, 8, 4, 8),
				s.TextColor(func() s.Color { return app.Palette.Get().Error }),
			)
		}, func() {})
		for i, option := range ask.Options {
			index := i
			labelText, best := askOptionLabel(option.Label)
			weight := s.Regular
			if best {
				weight = s.Semibold
			}
			opt := option
			hovered := ui.NewSignal(false)
			ui.Button("").Key(fmt.Sprintf("chat-ask-option:%s:%d", id, index)).Label(labelText).
				Disabled(pending).
				OnHover(hovered.Set).
				OnClick(func() { m.AnswerAsk(id, opt.Key) }).
				Style(s.Width(s.Fill), s.MinHeight(37), s.Padding(8, 12), s.Radius(8), s.Gap(8), s.Align(s.Start), s.BorderWidth(0),
					s.Background(func() s.Color {
						if hovered.Get() {
							return app.Palette.Get().Hover
						}
						return s.Transparent
					}),
				).Children(func() {
				ui.Column().Style(s.Grow(1), s.Gap(2), s.Align(s.Start)).Children(func() {
					ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
						if best {
							icons.Icon("star-filled").Style(
								s.Width(14), s.Height(14),
								s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
							)
						}
						ui.Text(labelText).Style(
							s.FontSize(bodySize(app)), s.FontWeight(weight), s.LineHeight(1.4),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						)
					})
					if opt.Detail != "" {
						ui.Text(opt.Detail).Style(
							s.FontSize(metaSize(app)), s.LineHeight(1.4),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					}
				})
				ui.Box().Style(s.Width(14), s.Height(20), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
					icons.Icon("chevron-right").Style(
						s.Width(14), s.Height(14),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				})
			})
		}
	})
}

func (m *Model) liveStatusVisible() bool {
	if m.Status.Get() != StatusReady {
		return false
	}
	lv := m.Live.Get()
	_ = m.Entries.Get()
	s := m.current()
	if s == nil {
		return false
	}
	if lv.Live != nil {
		if lv.Live.Ask != nil {
			return false
		}
		if lv.Live.Working || lv.Live.Compacting {
			return true
		}
	}
	for i := len(s.baseEntries) - 1; i >= 0; i-- {
		e := s.baseEntries[i]
		if e.Role != "assistant" {
			continue
		}
		for _, t := range e.Tools.Get() {
			if t.Running {
				return true
			}
		}
		break
	}
	return false
}

func (m *Model) nowTime() time.Time {
	if m.ctx != nil {
		return m.ctx.Now()
	}
	return time.Now()
}

func compactTokens(n int) string {
	switch {
	case n < 1000:
		return fmt.Sprintf("%d", n)
	case n < 1_000_000:
		if n < 10_000 {
			return strings.TrimRight(strings.TrimRight(fmt.Sprintf("%.1f", float64(n)/1000), "0"), ".") + "k"
		}
		return fmt.Sprintf("%.0fk", float64(n)/1000)
	case n < 1_000_000_000:
		if n < 10_000_000 {
			return strings.TrimRight(strings.TrimRight(fmt.Sprintf("%.1f", float64(n)/1_000_000), "0"), ".") + "M"
		}
		return fmt.Sprintf("%.0fM", float64(n)/1_000_000)
	default:
		return fmt.Sprintf("%.1fB", float64(n)/1_000_000_000)
	}
}

func runFor(d time.Duration) string {
	secs := int(d / time.Second)
	if secs < 1 {
		secs = 1
	}
	if secs < 60 {
		return fmt.Sprintf("%ds", secs)
	}
	return fmt.Sprintf("%dm %02ds", secs/60, secs%60)
}

func briefPath(text string) string {
	trimmed := strings.TrimSpace(text)
	if trimmed == "" || strings.ContainsAny(trimmed, " \t") {
		return trimmed
	}
	if strings.Contains(trimmed, "/") {
		return filepath.Base(trimmed)
	}
	return trimmed
}

func briefCommand(command string) string {
	var line string
	for _, l := range strings.Split(command, "\n") {
		if s := strings.TrimSpace(l); s != "" {
			line = s
			break
		}
	}
	for prev := ""; prev != line; {
		prev = line
		line = regexp.MustCompile(`^cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*(?:&&|;)\s*`).ReplaceAllString(line, "")
		line = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*=\S*\s+`).ReplaceAllString(line, "")
	}
	if len([]rune(line)) > 100 {
		return string([]rune(line)[:99]) + "…"
	}
	return line
}

func briefStep(name, summary string) (verb, what, line string) {
	lower := strings.ToLower(name)
	verbKey := ""
	switch {
	case lower == "edit" || lower == "write" || lower == "multiedit" || strings.Contains(lower, "edit") || strings.Contains(lower, "write") || strings.Contains(lower, "patch"):
		verbKey = "chat.stepEdit"
		what = briefPath(summary)
	case lower == "read" || strings.Contains(lower, "read"):
		verbKey = "chat.stepRead"
		what = briefPath(summary)
	case lower == "bash" || lower == "powershell" || lower == "exec" || lower == "run" || strings.Contains(lower, "bash") || strings.Contains(lower, "shell"):
		verbKey = "chat.stepRun"
		what = briefCommand(summary)
	case strings.Contains(lower, "grep") || strings.Contains(lower, "glob") || strings.Contains(lower, "search") || lower == "find":
		verbKey = "chat.stepFind"
		what = summary
	case lower == "ls" || lower == "list" || strings.Contains(lower, "list"):
		verbKey = "chat.stepList"
		what = briefPath(summary)
	case strings.Contains(lower, "web") || lower == "fetch":
		verbKey = "chat.stepWeb"
		what = summary
	case strings.Contains(lower, "todo") || strings.Contains(lower, "plan") || strings.Contains(lower, "taskcreate") || strings.Contains(lower, "taskupdate"):
		verbKey = "chat.stepPlan"
		what = summary
	case lower == "task" || lower == "agent" || lower == "spawn_agent" || strings.Contains(lower, "subagent"):
		verbKey = "chat.stepAgent"
		what = summary
	case lower == "skill":
		verbKey = "chat.stepSkill"
		what = summary
	case strings.Contains(lower, "test"):
		verbKey = "chat.stepTest"
		what = briefCommand(summary)
	case lower == "git":
		verbKey = "chat.stepGit"
		what = summary
	case strings.Contains(lower, "image") || strings.Contains(lower, "look"):
		verbKey = "chat.stepLook"
		what = briefPath(summary)
	default:
		verb = name
		what = summary
		if what != "" {
			line = verb + " " + what
		} else {
			line = verb
		}
		return verb, what, line
	}
	verb = i18n.T(verbKey)
	if what != "" {
		line = verb + " " + what
	} else {
		line = verb
	}
	return verb, what, line
}

func parseLiveTool(label string) (string, string) {
	trimmed := strings.TrimSpace(label)
	if trimmed == "" {
		return "", ""
	}
	idx := strings.IndexAny(trimmed, " \t")
	if idx < 0 {
		return trimmed, ""
	}
	return trimmed[:idx], strings.TrimSpace(trimmed[idx+1:])
}

func (m *Model) lastToolLine(s *session) string {
	if s == nil {
		return ""
	}
	for i := len(s.baseEntries) - 1; i >= 0; i-- {
		e := s.baseEntries[i]
		for j := len(e.Tools.Peek()) - 1; j >= 0; j-- {
			t := e.Tools.Peek()[j]
			if t.Running {
				continue
			}
			_, _, line := briefStep(t.Name, t.Summary)
			return line
		}
	}
	return ""
}

func (m *Model) runningToolLine(s *session) string {
	if s == nil {
		return ""
	}
	for i := len(s.baseEntries) - 1; i >= 0; i-- {
		e := s.baseEntries[i]
		for j := len(e.Tools.Peek()) - 1; j >= 0; j-- {
			t := e.Tools.Peek()[j]
			if t.Running {
				_, _, line := briefStep(t.Name, t.Summary)
				return line
			}
		}
	}
	return ""
}

func (m *Model) statusText() string {
	s := m.current()
	lv := m.Live.Get()
	if live := lv.Live; live != nil {
		if live.Compacting {
			return i18n.T("chat.compacting")
		}
		if live.Tool != "" {
			name, summary := parseLiveTool(live.Tool)
			_, _, line := briefStep(name, summary)
			return line
		}
		if live.Text != "" || live.Typing || (live.Progress != nil && live.Progress.Phase == "writing") {
			return i18n.T("chat.turnWriting")
		}
		nowText := i18n.T("chat.turnPreparing")
		if live.Progress != nil && live.Progress.Phase == "thinking" {
			nowText = i18n.T("chat.turnThinking")
		}
		if last := m.lastToolLine(s); last != "" {
			return fmt.Sprintf(i18n.T("chat.turnAfter"), nowText, last)
		}
		return nowText
	}
	if line := m.runningToolLine(s); line != "" {
		return line
	}
	if s != nil {
		for i := len(s.baseEntries) - 1; i >= 0; i-- {
			e := s.baseEntries[i]
			if e.Role == "assistant" {
				if !e.Done.Peek() && e.Text.Peek() != "" {
					return i18n.T("chat.turnWriting")
				}
				break
			}
		}
	}
	return i18n.T("chat.turnPreparing")
}

func (m *Model) statusPlan() string {
	lv := m.Live.Get()
	if lv.Live == nil || lv.Live.Progress == nil || lv.Live.Progress.Plan == nil {
		return ""
	}
	plan := lv.Live.Progress.Plan
	return fmt.Sprintf(i18n.T("chat.turnPlan"), plan.Done, plan.Total)
}

func (m *Model) statusTokens() string {
	lv := m.Live.Get()
	if lv.ContextUsed <= 0 {
		return ""
	}
	amount := compactTokens(lv.ContextUsed)
	if lv.ContextWindow > 0 {
		amount += "/" + compactTokens(lv.ContextWindow)
	}
	return fmt.Sprintf(i18n.T("chat.tokenCount"), amount)
}

func (m *Model) statusStarted(s *session, now time.Time) time.Time {
	lv := m.Live.Get()
	if lv.Live != nil && lv.Live.Progress != nil && lv.Live.Progress.StartedAt > 0 {
		return time.UnixMilli(lv.Live.Progress.StartedAt)
	}
	if s == nil {
		return time.Time{}
	}
	for i := len(s.baseEntries) - 1; i >= 0; i-- {
		e := s.baseEntries[i]
		if e.Role == "user" {
			ts, err := time.Parse(time.RFC3339Nano, e.Timestamp)
			if err != nil {
				ts, err = time.Parse(time.RFC3339, e.Timestamp)
			}
			if err == nil {
				return ts
			}
		}
	}
	return time.Time{}
}

func (m *Model) statusElapsed(now time.Time) string {
	s := m.current()
	started := m.statusStarted(s, now)
	if started.IsZero() {
		return ""
	}
	if now.Before(started) {
		return runFor(0)
	}
	return runFor(now.Sub(started))
}

func (m *Model) statusQuiet(now time.Time) string {
	lv := m.Live.Get()
	if lv.Live == nil || lv.Live.Progress == nil || lv.Live.Progress.MovedAt <= 0 {
		return ""
	}
	still := now.Sub(time.UnixMilli(lv.Live.Progress.MovedAt))
	if still < 60*time.Second {
		return ""
	}
	return fmt.Sprintf(i18n.T("chat.turnQuiet"), runFor(still))
}

func liveStatusRow(app *state.App, m *Model) {
	now := ui.NewSignal(m.nowTime())
	tick := startUITicker(time.Second, func() { now.Set(m.nowTime()) })
	ui.OnCleanup(tick.Close)
	ui.Row().Key("chat-live-status").Style(
		s.Width(s.Fill), s.MinHeight(28), s.Gap(8), s.Align(s.Center),
	).Children(func() {
		dotsView(app, "chat-live-dots", func() string { return m.statusText() })
		ui.Text(func() string { return m.statusText() }).Style(
			s.Font("monospace"), s.FontSize(metaSize(app)), s.Grow(1), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Show(func() bool { return m.statusQuiet(now.Get()) != "" }, func() {
			ui.Text(func() string { return m.statusQuiet(now.Get()) }).Style(
				s.Font("monospace"), s.FontSize(metaSize(app)),
				s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
			)
		}, func() {})
		ui.Show(func() bool { return m.statusPlan() != "" }, func() {
			ui.Text(func() string { return m.statusPlan() }).Style(
				s.Font("monospace"), s.FontSize(metaSize(app)),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}, func() {})
		ui.Show(func() bool { return m.statusTokens() != "" }, func() {
			ui.Text(func() string { return m.statusTokens() }).Style(
				s.Font("monospace"), s.FontSize(metaSize(app)),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}, func() {})
		ui.Show(func() bool { return m.statusElapsed(now.Get()) != "" }, func() {
			ui.Text(func() string { return m.statusElapsed(now.Get()) }).Style(
				s.Font("monospace"), s.FontSize(metaSize(app)),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}, func() {})
	})
}

func composer(app *state.App, m *Model) {
	h := m.composerHandle()
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(8, 6, 17, 6), s.Align(s.Center),
	).Children(func() {
		ui.Show(func() bool { return m.QuestionMoved != nil && m.QuestionMoved.Get() }, func() {
			ui.Row().Key("chat-question-moved").Style(
				s.Width(s.Fill), s.MaxWidth(784), s.Padding(8, 7), s.Radius(8),
				s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				s.Background(func() s.Color { return app.Palette.Get().Surface }),
			).Children(func() {
				ui.Text(func() string { return i18n.T("chat.questionChanged") }).Style(
					s.FontSize(metaSize(app)), s.LineHeight(1.4), s.Grow(1), s.MinWidth(0),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
		}, func() {})
		gateAsks(app, m)
		composerBox(app, m, h)
	})
}

func composerBox(app *state.App, m *Model, h feature.ComposerHandle) {
	dragOver := ui.NewSignal(false)
	ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center)).
		OnFileDragOver(dragOver.Set).
		OnFileDrop(func(files []string) {
			dragOver.Set(false)
			if m.registry != nil && len(m.registry.ComposerDrops()) > 0 {
				for _, drop := range m.registry.ComposerDrops() {
					drop.Handle(app, h, files)
				}
				return
			}
			for _, path := range files {
				m.AddAttachment(feature.Attachment{Name: filepath.Base(path), Path: path})
			}
		}).Children(func() {
		card := ui.Column().Style(
			s.Width(s.Fill), s.MaxWidth(784), s.Radius(12), s.Overflow(s.Clip),
			s.BorderWidth(1), s.BorderColor(s.Palette.Border),
			s.FocusWithin(s.BorderColor(s.Palette.BorderStrong)),
			s.Background(func() s.Color {
				p := app.Palette.Get()
				return p.Inset.Mix(p.Paper, 0.4)
			}),
		)
		card.Children(func() {
			if m.registry != nil {
				for _, area := range m.registry.ComposerAreas() {
					a := area
					a.View(app, h)
				}
			}
			last := m.Draft.Peek()
			ta := ui.TextAreaBase(m.Draft)
			m.editor = ta
			ta.Lines(1, 8).
				Placeholder(func() string {
					if t, ok := app.SelectedTask(); ok && t.Archived {
						return i18n.T("chat.placeholderArchived")
					}
					return i18n.T("chat.placeholder")
				}).
				OnTextKey(func(k ui.TextKey) bool {
					if m.editor != nil && m.editor.Valid() && m.editor.Composing() {
						return false
					}
					if m.registry != nil {
						ck := feature.ComposerKey{Key: k.Key, Mods: k.Mods}
						for _, hook := range m.registry.ComposerKeyHooks() {
							if hook.Handle(app, h, ck) {
								return true
							}
						}
					}
					if k.Key == ui.KeyEnter && k.Mods == ui.Shift {
						if m.editor != nil && m.editor.Valid() {
							start, end := m.editor.TextSelection()
							m.editor.ReplaceText(start, end, "\n")
						} else {
							k.SetText(k.Text() + "\n")
						}
						m.saveDraft()
						return true
					}
					if k.Key == ui.KeyEnter && k.Mods == 0 {
						before := m.Draft.Peek()
						m.Send()
						if before != "" && m.Draft.Peek() == "" {
							k.SetText("")
						}
						return true
					}
					return false
				}).
				OnChange(func() {
					now := m.Draft.Peek()
					typed := ""
					if len(now) > len(last) && strings.HasPrefix(now, last) {
						typed = now[len(last):]
					}
					prev := last
					last = now
					if m.registry != nil {
						ck := feature.ComposerKey{Typed: typed}
						for _, hook := range m.registry.ComposerKeyHooks() {
							if hook.Handle(app, h, ck) {
								if m.Draft.Peek() == now {
									m.SetDraft(prev)
								}
								last = m.Draft.Peek()
								break
							}
						}
					}
					m.saveDraft()
				}).
				Style(
					s.Width(s.Fill), s.MinHeight(0), s.Padding(12, 18, 13, 14),
					s.FontSize(displaySize(app)), s.LineHeight(1.375),
					s.TextColor(s.Palette.Text),
					s.PlaceholderColor(func() s.Color { return app.Palette.Get().Muted }),
					s.Background(s.Transparent), s.BorderWidth(0), s.Radius(0),
				).
				Key("composer-input").
				Label(func() string { return i18n.T("chat.placeholder") }).
				Ref(&m.input).
				Focus()
			ui.Row().Style(s.Width(s.Fill), s.Padding(0, 10, 10, 10), s.Gap(4), s.Align(s.Center)).Children(func() {
				if m.registry != nil {
					for _, control := range m.registry.ComposerControls() {
						c := control
						if !c.End {
							c.View(app, h)
						}
					}
				}
				ui.Box().Style(s.Grow(1))
				if m.registry != nil {
					for _, control := range m.registry.ComposerControls() {
						c := control
						if c.End {
							c.View(app, h)
						}
					}
				}
			})
			ui.Show(dragOver, func() {
				ui.Box().Style(
					s.Position(s.Absolute), s.Top(0), s.Right(0), s.Bottom(0), s.Left(0),
					s.Align(s.Center), s.Justify(s.Center), s.Radius(12),
					s.BorderWidth(2), s.BorderColor(s.Palette.Accent),
					s.Background(func() s.Color {
						p := app.Palette.Get()
						return p.Surface.Mix(p.Paper, 0.12)
					}),
				).Children(func() {
					ui.Text(func() string { return i18n.T("composer.dropHint") }).Style(
						s.FontSize(metaSize(app)), s.TextColor(s.Palette.Accent),
					)
				})
			}, func() {})
		})
		if m.registry != nil {
			for _, popup := range m.registry.ComposerPopups() {
				p := popup
				p.View(app, h, card)
			}
		}
	})
}

func emptyState(app *state.App) {
	ui.Show(func() bool { return len(app.Tasks.Get()) == 0 }, func() {
		welcomeView(app)
	}, func() {
		ui.Column().Style(
			s.Width(s.Fill), s.Height(s.Fill), s.Align(s.Center), s.Justify(s.Center), s.Gap(6),
		).Children(func() {
			ui.Text(func() string { return i18n.T("sessions.selectOne") }).Style(
				s.FontSize(displaySize(app)), s.FontWeight(s.Medium), s.TextColor(s.Palette.Text),
			)
			ui.Text(func() string { return i18n.T("sessions.selectHint") }).Style(
				s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
	})
}

func compactionRow(app *state.App, e *Entry) {
	text := i18n.T("chat.compacted")
	if e.TokensBefore != nil {
		text = fmt.Sprintf(i18n.T("chat.compactedFrom"), compactTokens(*e.TokensBefore))
	}
	ui.Row().Key("chat-compaction:"+e.Key).Style(
		s.Width(s.Fill), s.Padding(6, 0), s.Gap(6), s.Align(s.Center),
	).Children(func() {
		ui.Text(text).Style(
			s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		when := clockLabel(app, e.Timestamp)
		if when != "" {
			ui.Text("· "+when).Style(
				s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}
	})
}

func interruptedRow(app *state.App) {
	ui.Text(i18n.T("chat.interrupted")).Style(
		s.FontSize(bodySize(app)), s.Padding(4, 0),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func noticeRow(app *state.App, e *Entry) {
	ui.Column().Key("chat-notice:"+e.Key).Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
			ui.Text(e.NoticeKind).Style(
				s.FontSize(metaSize(app)), s.FontWeight(s.Medium),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			if e.NoticeStatus != "" {
				ui.Text(e.NoticeStatus).Style(
					s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
				)
			}
			ui.Text(e.NoticeSummary).Style(
				s.FontSize(bodySize(app)), s.Grow(1), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			if when := clockLabel(app, e.Timestamp); when != "" {
				ui.Text(when).Style(
					s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			}
		})
		if e.NoticeDetails != "" && e.NoticeDetails != e.NoticeSummary {
			ui.Text(e.NoticeDetails).Selectable().Style(
				s.FontSize(metaSize(app)), s.LineHeight(1.45), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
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
