package chat

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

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
