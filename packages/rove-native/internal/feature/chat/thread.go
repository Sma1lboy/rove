package chat

import (
	"fmt"
	"rove-native/internal/feature/chat/readplace"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func thread(app *state.App, m *Model) {
	m.watchTabRow()
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		pastBanner(app, m)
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
					kit.Button(app, kit.ButtonProps{Key: "chat-sub-retry", Label: func() string { return i18n.T("chat.retry") }, OnClick: m.Resubscribe})
				}, func() {})
			})
		}, func() {})
		ui.Show(func() bool { return m.Older.Get() != "" && (m.OlderStalled.Get() || m.OlderTop.Get()) }, func() {
			ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center)).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.MaxWidth(768), s.Padding(8, 12)).Children(func() {
					kit.Button(app, kit.ButtonProps{Key: "chat-load-older", Label: func() string { return i18n.T("chat.loadOlder") }, OnClick: m.LoadOlder})
				})
			})
		}, func() {})
		ui.Watch(func() bool {
			// current() reads plain fields: without these the first run, with no
			// session yet, would subscribe to nothing and never run again.
			m.app.Tabs.Get()
			m.Status.Get()
			sess := m.current()
			return sess != nil && m.engineDead(sess)
		}, func(dead, _ bool) {
			if sess := m.current(); dead && sess != nil {
				m.armStuck(sess)
			}
		})
		// A bot never shows its terminal; a blank one still lists what was sent.
		listed := func() bool {
			n := len(m.Entries.Get())
			switch m.Status.Get() {
			case StatusReady, StatusEmpty:
				return n > 0
			case StatusTerminal:
				return n > 0 && selectedChatsAsBot(app)
			}
			return false
		}
		blank := func() bool {
			st := m.Status.Get()
			return !listed() && (st == StatusReady || st == StatusEmpty || (st == StatusTerminal && selectedChatsAsBot(app)))
		}
		ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			ui.Show(listed, func() {
				threadList(app, m)
			}, func() {})
			ui.Show(blank, func() {
				rewoundRows(app, m, nil, false)
				noteView(app, func() string { return m.blankNote(app) })
				ui.Column().Style(s.Width(s.Fill), s.Align(s.Center), s.Padding(0, 12)).Children(func() {
					ui.Column().Style(s.Width(s.Fill), s.MaxWidth(768)).Children(func() { failedTurnRow(app, m, nil) })
				})
			}, func() {})
			ui.Show(func() bool { return m.Status.Get() == StatusLoading }, func() {
				shown := ui.NewSignal(false)
				ui.OnCleanup(m.after(300*time.Millisecond, func() { shown.Set(true) }))
				ui.Column().Style(s.Grow(1), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
					ui.Show(shown.Get, func() {
						dotsView(app, "chat-loading", func() string { return i18n.T("chat.loadingOlder") })
					}, func() {})
				})
			}, func() {})
			ui.Show(func() bool { return m.Status.Get() == StatusTerminal && !selectedChatsAsBot(app) }, func() {
				terminalView(app, m)
			}, func() {})
			ui.Show(func() bool { return m.Status.Get() == StatusError }, func() {
				ui.Row().Style(s.Grow(1), s.Width(s.Fill), s.Justify(s.Center)).Children(func() {
					ui.Column().Style(s.Width(s.Fill), s.MaxWidth(768), s.Padding(0, 12)).Children(func() {
						ui.Text(func() string {
							return m.ErrMsg.Get()
						}).Style(s.FontSize(metaSize(app)), s.Padding(8, 0), s.TextColor(func() s.Color { return app.Palette.Get().Error }))
						ui.Row().Style(s.Padding(8, 0)).Children(func() {
							kit.Button(app, kit.ButtonProps{Key: "chat-retry", Label: func() string { return i18n.T("chat.retry") }, OnClick: m.Retry})
						})
					})
				})
			}, func() {})
		})
		ui.Show(m.liveStatusVisible, func() {
			ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center)).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.MaxWidth(768), s.Padding(2, 12, 4, 12)).Children(func() {
					liveStatusRow(app, m)
				})
			})
		}, func() {})
		waitingTray(app, m)
	})
}

func (m *Model) blankNote(app *state.App) string {
	lv := m.Live.Get()
	s := m.current()
	if s != nil && s.startedOver && selectedChatsAsBot(app) {
		return fmt.Sprintf(i18n.T("chat.greeting"), m.sessionTitle(s.id))
	}
	if lv.Live != nil && lv.Live.Working {
		return i18n.T("chat.started")
	}
	return i18n.T("chat.noTranscript")
}

func (m *Model) quoteText(text string) {
	quote := replyQuote(text)
	if quote == "" {
		return
	}
	if typed := strings.TrimRight(m.Draft.Peek(), "\n "); typed != "" {
		quote = typed + "\n\n" + quote
	}
	m.SetDraft(quote)
	m.focusInput()
}

func selectedText(el ui.Element) string {
	var parts []string
	for _, p := range el.SelectedTexts() {
		r := []rune(p.Text)
		if p.Start >= 0 && p.End <= len(r) && p.Start < p.End {
			parts = append(parts, string(r[p.Start:p.End]))
		}
	}
	return strings.Join(parts, "\n")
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
	app.Post(func() { app.ChatTails.Set(app.ChatTails.Peek() + 1) })
	ui.OnCleanup(func() { app.Post(func() { app.ChatTails.Set(app.ChatTails.Peek() - 1) }) })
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
			session := m.shown()
			if session == nil || session.older == "" || session.loadingOlder || session.olderStalled {
				return nil
			}
			return session
		}
		probe := false
		if m.places == nil {
			m.places = map[string]readplace.Place{}
		}
		keeper := &readplace.Keeper{Places: m.places, Rows: map[string]ui.Element{}}
		holder := ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Position(s.Relative)).Selectable()
		// ponytail: "away" is counted in rows, the list gives no pixel offset.
		away, fresh := ui.NewSignal(false), ui.NewSignal(false)
		checking := false
		checkEnd := func() {
			if checking {
				return
			}
			checking = true
			frames := 0
			ui.OnFrame(func(ui.Frame) bool {
				frames++
				if frames < 2 {
					return true
				}
				checking = false
				if list != nil && list.Valid() {
					_, l := list.Visible()
					far := !list.AtEnd() && l < len(m.Entries.Peek())-1
					away.Set(far)
					if !far {
						fresh.Set(false)
					}
				}
				return false
			})
		}
		holder.OnScroll(func(ev ui.ScrollEvent) bool {
			if list != nil {
				f, _ := list.Visible()
				atTop := f == 0 && canOlder() != nil
				if atTop != m.OlderTop.Peek() {
					m.OlderTop.Set(atTop)
				}
			}
			checkEnd()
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
			ui.Watch(func() int { return len(m.Entries.Get()) }, func(n, prev int) {
				if n > prev && away.Peek() {
					fresh.Set(true)
				}
			})
			list = ui.List(m.Entries, func(e *Entry) string { return e.Key }, func(e *Entry, _ ui.ListRow) {
				row := ui.Column().Style(s.Width(s.Fill), s.Align(s.Center))
				keeper.Rows[e.Key] = row
				row.Children(func() {
					ui.Column().Style(
						s.Width(s.Fill), s.MaxWidth(784), s.Padding(0, 8), s.Radius(8),
						s.Background(func() s.Color {
							if ss.focus.Get() == e.Key {
								return app.Palette.Get().AccentSoft
							}
							return s.Transparent
						}),
					).Children(func() {
						rewoundRows(app, m, e, true)
						entryRow(app, m, e)
						rewoundRows(app, m, e, false)
						failedTurnRow(app, m, e)
					})
				})
			}).RowStyle(s.Padding(2, 0)).Style(
				s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
				s.Padding(5, 4, 16, 4), s.Gap(16),
				s.PaddingTop(func() float32 {
					if app.HeaderStrip != nil && app.HeaderStrip() {
						return 45
					}
					return 5
				}),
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
			floating := func(key string, label func() string, iconName string, run func()) {
				ui.Row().Style(s.Position(s.Absolute), s.Left(0), s.Right(0), s.Bottom(8), s.Justify(s.Center)).Children(func() {
					ui.Button("").Key(key).Label(label).OnClick(run).Style(
						s.Height(32), s.Padding(0, 12), s.Gap(6), s.Align(s.Center), s.Radius(8), s.BorderWidth(1),
						s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
						s.Background(func() s.Color { return app.Palette.Get().Menu }),
					).Children(func() {
						ui.Text(label).Style(s.FontSize(metaSize(app)), s.FontWeight(s.Medium),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
						if iconName != "" {
							icons.Icon(iconName).Style(s.Width(14), s.Height(14),
								s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
						}
					})
				})
			}
			ui.Show(func() bool { return len(holder.SelectedTexts()) > 0 && !holder.Selecting() }, func() {
				picked := selectedText(holder)
				floating("chat-quote-selection", func() string { return i18n.T("chat.quote") }, "reply", func() { m.quoteText(picked) })
			}, func() {
				ui.Show(away.Get, func() {
					floating("chat-jump", func() string {
						if fresh.Get() {
							return i18n.T("chat.newMessages")
						}
						return i18n.T("chat.latest")
					}, "chevron-down", func() {
						list.ScrollToEnd()
						away.Set(false)
						fresh.Set(false)
					})
				}, func() {})
			})
			if idx := ss.scrollIndex.Peek(); idx >= 0 {
				kit.NextFrame(func() {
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
		ui.AfterFrame(func() {
			if list == nil || m.Past.Peek() {
				return
			}
			entries := m.Entries.Peek()
			keys := make([]string, len(entries))
			for i, e := range entries {
				keys[i] = e.Key
			}
			jumping := m.jump != nil || ss.scrollIndex.Peek() >= 0
			if switched, unread := keeper.Frame(list, chatKey(m.taskID, m.tabID), keys, jumping); switched {
				away.Set(false)
				fresh.Set(unread)
				checkEnd()
			}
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
