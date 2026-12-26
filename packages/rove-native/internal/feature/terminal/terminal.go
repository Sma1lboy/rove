package terminal

import (
	"fmt"
	"strconv"
	"strings"

	myterm "github.com/egoist/mygo/plugins/terminal"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/keys"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func typeScale(app *state.App) theme.TypeScale {
	return theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
}

func Tabs(app *state.App, taskID string) []Tab {
	if taskID == "" {
		return nil
	}
	sess := managerFor(app).session(taskID)
	sess.refresh(false)
	return sess.Tabs.Get()
}

func TabLabel(t Tab) string {
	if t.Title != "" {
		return t.Title
	}
	if t.EngineName != "" {
		return t.EngineName
	}
	if t.Kind == "engine" {
		return i18n.T("terminal.tabEngine")
	}
	return i18n.T("terminal.tabShell")
}

func TabStrip(app *state.App, taskID, selectedID string, onSelect func(tabID string)) {
	if taskID == "" {
		return
	}
	if c := ui.Current(); c != nil {
		app.Attach(c)
	}
	sess := managerFor(app).session(taskID)
	sess.retain()
	ui.OnCleanup(sess.release)
	selected := ui.NewSignal(selectedID)
	bindStrip(app, sess, selected, onSelect)
	sess.refresh(false)
}

func TabStripSignal(app *state.App, taskID string, selected *ui.Signal[string], onSelect func(tabID string)) {
	if taskID == "" || selected == nil {
		return
	}
	if c := ui.Current(); c != nil {
		app.Attach(c)
	}
	sess := managerFor(app).session(taskID)
	sess.retain()
	ui.OnCleanup(sess.release)
	bindStrip(app, sess, selected, onSelect)
	sess.refresh(false)
}

func bindStrip(app *state.App, sess *tabSession, selected *ui.Signal[string], onSelect func(string)) {
	idx := ui.NewSignal(-1)
	syncing := false
	sync := func(tabs []Tab, id string) {
		next := indexOf(tabs, id)
		if next == idx.Peek() {
			return
		}
		syncing = true
		idx.Set(next)
		syncing = false
	}
	ui.WatchFunc(sess.Tabs.Get, func(tabs, _ []Tab) { sync(tabs, selected.Peek()) }, tabsEqual)
	ui.Watch(selected.Get, func(id, _ string) { sync(sess.Tabs.Peek(), id) })
	ui.Watch(idx.Get, func(i, _ int) {
		if syncing || i < 0 {
			return
		}
		tabs := sess.Tabs.Peek()
		if i >= len(tabs) || tabs[i].ID == selected.Peek() {
			return
		}
		selected.Set(tabs[i].ID)
		if onSelect != nil {
			onSelect(tabs[i].ID)
		}
	})
	tabs := ui.TabsBase(idx)
	tabs.List.Label(func() string { return i18n.T("terminal.tabsLabel") }).Style(
		s.Height(28), s.Width(s.Fill), s.Direction(s.Horizontal), s.Align(s.Center),
		s.Gap(2), s.NoShrink(true), s.Overflow(s.ScrollX),
	).ScrollbarStyle(ui.ScrollbarStyle{TrackWidth: 3, ThumbWidth: 3})
	tabs.List.Children(func() {
		ui.For(sess.Tabs, func(t Tab) string { return t.ID }, func(t Tab) {
			tab := t
			tabs.Tab().Key("terminal-tab:"+tab.ID).Label(func() string { return TabLabel(tab) }).Style(
				s.Height(26), s.MaxWidth(220), s.Padding(0, 12), s.Radius(8), s.Gap(4),
				s.Direction(s.Horizontal), s.Align(s.Center), s.NoShrink(true),
				s.Cursor(s.CursorPointer),
				s.Background(s.Transparent),
				s.TextColor(s.Palette.TextMuted),
				s.Hover(
					s.Background(s.Palette.SurfaceHover),
					s.TextColor(s.Palette.Text),
				),
				s.Checked(
					s.Background(s.Palette.Surface),
					s.TextColor(s.Palette.Text),
				),
			).Children(func() {
				ui.Text(strconv.Itoa(tab.Index+1)).Style(
					s.FontSize(typeScale(app).Meta), s.FontWeight(s.Medium), s.NoShrink(true),
					s.TextColor(func() s.Color {
						p := app.Palette.Get()
						if idx.Get() == tab.Index {
							return p.Accent
						}
						return p.Subtle
					}),
				)
				ui.Text(func() string { return TabLabel(tab) }).Style(
					s.FontSize(typeScale(app).Meta), s.SingleLine(true),
				)
			})
		})
	})
}

func indexOf(tabs []Tab, id string) int {
	if id == "" {
		return -1
	}
	for i, t := range tabs {
		if t.ID == id {
			return i
		}
	}
	return -1
}

func (p *pane) build(app *state.App) {
	ui.Column().Style(
		s.Width(s.Fill), s.Height(s.Fill), s.Grow(1), s.MinHeight(0),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		p.body(app)
		p.overlay(app)
		p.quoteOverlay(app)
		p.searchBar(app)
	})
}

func (p *pane) body(app *state.App) {
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Show(func() bool { return p.Phase.Get() == PhaseIdle }, func() {
			p.centerText(app, func() string { return i18n.T("terminal.noSession") })
		}, func() {})
		ui.Show(func() bool { return p.Phase.Get() == PhaseLoading }, func() {
			ui.Column().Style(s.Grow(1), s.Width(s.Fill), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
				ui.Spinner().Label(func() string { return i18n.T("terminal.loading") })
			})
		}, func() {})
		ui.Show(func() bool { return p.Phase.Get() == PhaseEmpty }, func() {
			p.centerText(app, func() string { return i18n.T("terminal.empty") })
		}, func() {})
		ui.Show(func() bool { return p.Term.Get() == nil && p.Phase.Get() == PhaseError }, func() {
			p.centerError(app)
		}, func() {})
		ui.DynamicOn(p.Term.Get, func(term *myterm.Terminal) {
			if term == nil {
				p.termEl = ui.Element{}
				return
			}
			ui.Column().Style(
				s.Grow(1), s.Width(s.Fill), s.Height(s.Fill), s.MinHeight(0),
				s.PaddingLeft(3),
				s.Background(func() s.Color { return app.Palette.Get().Paper }),
			).Children(func() {
				key := "terminal-view"
				if p.leaf != "" {
					key = "terminal-view:" + p.leaf
				}
				el := myterm.View(term).Key(key).Label(func() string {
					return i18n.T("terminal.termLabel")
				}).Style(
					s.Grow(1), s.Width(s.Fill), s.Height(s.Fill), s.MinHeight(0),
				)
				el.FocusBind(p.Focused, true)
				keys.TrackSurface(app, keys.SurfaceTerminal, el)
				p.termEl = el
				if p.takeFocus() {
					el.Focus()
				}
			})
		})
		ui.Show(func() bool {
			return p.Term.Get() == nil && (p.Phase.Get() == PhaseEnded || p.Phase.Get() == PhaseNotLive)
		}, func() {
			p.tailView(app)
		}, func() {})
	})
}

func (p *pane) tailView(app *state.App) {
	ui.ScrollView().Key("terminal-tail").Label(func() string { return i18n.T("terminal.tailLabel") }).Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(10, 12),
	).Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.MinWidth(s.Fill)).Children(func() {
			ui.Text(func() string { return strings.Join(p.Tail.Get(), "\n") }).Selectable().Style(
				s.Font("monospace"), s.FontSize(typeScale(app).Meta), s.LineHeight(1.45),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
	})
}

func (p *pane) overlay(app *state.App) {
	ui.Column().Style(
		s.Position(s.Absolute), s.Right(10), s.Bottom(10), s.Gap(6),
		s.Align(s.End), s.MaxWidth(s.Percent(100)),
	).Children(func() {
		ui.Show(func() bool { _, ok := p.interruptedRow(); return ok }, func() {
			p.interruptedBar(app)
		}, func() {})
		ui.Show(func() bool {
			since := p.RateLimited.Get()
			return since > 0 && p.RateDismiss.Get() != since && p.Notice.Get().Kind == NoticeNone && !p.EngineExited.Get()
		}, func() {
			noticeBar(app, func() string { return i18n.T("terminal.usageLimit") }, false, func() {
				linkButton(app, func() string { return i18n.T("terminal.resumeQuota") }, "terminal-resume-quota", p.resumeQuota)
				linkButton(app, func() string { return i18n.T("terminal.dismiss") }, "terminal-dismiss-limit", func() {
					p.RateDismiss.Set(p.RateLimited.Peek())
				})
			})
		}, func() {})
		ui.Show(func() bool {
			return p.Failure.Get() != nil && (p.EngineExited.Get() || p.Notice.Get().Kind == NoticeExited || p.Notice.Get().Kind == NoticeExitedNoCode)
		}, func() {
			p.failureBar(app)
		}, func() {})
		ui.Show(func() bool { return p.Term.Get() != nil && p.Scrolled.Get() > 0 }, func() {
			scrollPill(app).Children(func() {
				ui.Text(func() string { return fmt.Sprintf(i18n.T("terminal.scrolledBack"), p.Scrolled.Get()) }).Style(
					s.FontSize(typeScale(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
				)
				linkButton(app, func() string { return i18n.T("terminal.scrollFirst") }, "terminal-scroll-first", func() {
					if term := p.Term.Peek(); term != nil {
						term.ScrollToRow(0)
						p.app.Post(func() { p.refreshScrolled(p.currentActive()) })
					}
				})
				linkButton(app, func() string { return i18n.T("terminal.scrollLatest") }, "terminal-scroll-latest", func() {
					if term := p.Term.Peek(); term != nil {
						term.ScrollToBottom()
						p.Scrolled.Set(0)
					}
				})
			})
		}, func() {})
		ui.Show(func() bool {
			return p.EngineExited.Get() && p.Failure.Get() == nil && p.Notice.Get().Kind == NoticeNone
		}, func() {
			noticeBar(app, func() string { return i18n.T("terminal.engineExited") }, false, func() {
				if p.leaf == "" {
					p.reopenButton(app)
				}
			})
		}, func() {})
		ui.Show(func() bool {
			n := p.Notice.Get()
			if p.Term.Get() == nil && p.Phase.Get() == PhaseError {
				return false
			}
			if p.Failure.Get() != nil && (n.Kind == NoticeExited || n.Kind == NoticeExitedNoCode) {
				return false
			}
			return n.Kind != NoticeNone
		}, func() {
			ui.DynamicOn(p.Notice.Get, func(n Notice) {
				noticeBar(app, func() string { return noticeText(n) }, n.Error, func() {
					if n.Retry {
						linkButton(app, func() string { return i18n.T("terminal.retry") }, "terminal-retry", p.Retry)
					}
					switch n.Kind {
					case NoticeRestored, NoticeExited, NoticeExitedNoCode, NoticeNotLive:
						if p.leaf == "" {
							p.reopenButton(app)
						}
					}
				})
			})
		}, func() {})
		ui.Show(func() bool { return p.Held.Get().Text != "" }, func() {
			bar(app).Children(func() {
				ui.Text(func() string {
					return i18n.T("terminal.keysHeld") + p.Held.Get().Text
				}).Style(s.FontSize(typeScale(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
				linkButton(app, func() string { return i18n.T("terminal.keysSend") }, "terminal-held-send", p.HeldSend)
				linkButton(app, func() string { return i18n.T("terminal.keysDrop") }, "terminal-held-drop", p.HeldDrop)
			})
		}, func() {})
	})
}

func bar(app *state.App) ui.Element {
	return ui.Row().Style(
		s.Padding(8, 16), s.Radius(12), s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
		s.Gap(4), s.Wrap(true), s.Align(s.Center), s.MaxWidth(s.Percent(100)),
	)
}

func scrollPill(app *state.App) ui.Element {
	return ui.Row().Style(
		s.Padding(4, 12), s.Radius(8), s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
		s.Gap(12), s.Align(s.Center), s.Font("monospace"),
	)
}

func noticeBar(app *state.App, text func() string, isErr bool, extra func()) {
	el := bar(app)
	el.Children(func() {
		ui.Text(text).Style(
			s.FontSize(typeScale(app).Meta),
			s.TextColor(func() s.Color {
				if isErr {
					return app.Palette.Get().Error
				}
				return app.Palette.Get().Muted
			}),
		)
		if extra != nil {
			extra()
		}
	})
}

func linkButton(app *state.App, label func() string, key string, onClick func()) {
	ui.Button(label).Key(key).OnClick(onClick).Style(
		s.Padding(2, 4), s.BorderWidth(0), s.Background(s.Transparent),
		s.FontSize(typeScale(app).Meta), s.FontWeight(s.Medium), s.NoShrink(true),
		s.Cursor(s.CursorPointer),
		s.TextColor(s.Palette.Accent),
		s.Hover(s.Background(s.Transparent), s.TextColor(s.Palette.AccentHover)),
	)
}

func (p *pane) centerText(app *state.App, text func() string) {
	ui.Column().Style(s.Grow(1), s.Width(s.Fill), s.Align(s.Center), s.Justify(s.Center), s.Padding(16)).Children(func() {
		ui.Text(text).Style(
			s.FontSize(typeScale(app).Meta), s.TextAlign(s.Center), s.MaxWidth(280),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	})
}

func (p *pane) centerError(app *state.App) {
	ui.Column().Style(
		s.Grow(1), s.Width(s.Fill), s.Align(s.Center), s.Justify(s.Center),
		s.Padding(16), s.Gap(8),
	).Children(func() {
		ui.DynamicOn(p.Notice.Get, func(n Notice) {
			if n.Kind == NoticeNone {
				return
			}
			ui.Text(noticeText(n)).Style(
				s.FontSize(typeScale(app).Meta), s.TextAlign(s.Center), s.MaxWidth(280),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			if n.Retry {
				ui.Button(func() string { return i18n.T("terminal.retry") }).Key("terminal-retry").OnClick(p.Retry).Style(
					s.FontSize(typeScale(app).Meta), s.Padding(4, 12), s.Radius(999),
				)
			}
		})
	})
}

func (p *pane) searchBar(app *state.App) {
	ui.Show(p.SearchOpen.Get, func() {
		ui.Row().Style(
			s.Position(s.Absolute), s.Right(10), s.Top(10), s.Gap(4), s.Align(s.Center),
			s.Padding(4, 8), s.Radius(10), s.BorderWidth(1),
			s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Background(func() s.Color { return app.Palette.Get().Menu }),
		).Children(func() {
			inp := ui.TextInput(p.SearchQuery).
				Placeholder(func() string { return i18n.T("terminal.searchPlaceholder") }).
				OnChange(func() {
					if term := p.Term.Peek(); term != nil {
						term.Search(p.SearchQuery.Peek())
					}
				}).
				OnTextKey(func(k ui.TextKey) bool {
					term := p.Term.Peek()
					if term == nil {
						return false
					}
					switch k.Key {
					case ui.KeyEscape:
						p.closeSearch()
						return true
					case ui.KeyEnter:
						if k.Mods == ui.Shift {
							term.SearchPrevious()
						} else {
							term.SearchNext()
						}
						return true
					}
					return false
				})
			inp.Key("terminal-search-input").
				Label(func() string { return i18n.T("terminal.searchLabel") }).
				Style(s.Width(180), s.FontSize(typeScale(app).Meta), s.Padding(2, 4), s.BorderWidth(0), s.Background(s.Transparent), s.TextColor(s.Palette.Text))
			inp.Ref(&p.searchEl)
			inp.Focus()
			ui.Text(func() string { return searchCount(p.SearchStatus.Get()) }).Style(
				s.FontSize(typeScale(app).Meta), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			linkButton(app, func() string { return i18n.T("terminal.searchPrev") }, "terminal-search-prev", func() {
				if term := p.Term.Peek(); term != nil {
					term.SearchPrevious()
				}
			})
			linkButton(app, func() string { return i18n.T("terminal.searchNext") }, "terminal-search-next", func() {
				if term := p.Term.Peek(); term != nil {
					term.SearchNext()
				}
			})
			linkButton(app, func() string { return "×" }, "terminal-search-close", p.closeSearch)
		})
	}, func() {})
}

func searchCount(st myterm.SearchStatus) string {
	if st.Text == "" {
		return ""
	}
	if st.Total == 0 {
		if st.Searching {
			return "…"
		}
		return i18n.T("terminal.searchNone")
	}
	return fmt.Sprintf(i18n.T("terminal.searchCount"), st.Selected, st.Total)
}

func (p *pane) reopenButton(app *state.App) {
	label := func() string {
		if p.Reopening.Get() {
			return i18n.T("terminal.reopening")
		}
		return i18n.T("terminal.reopen")
	}
	linkButton(app, label, "terminal-reopen", func() {
		if p.Reopening.Peek() {
			return
		}
		p.Reopen()
	})
}

func noticeText(n Notice) string {
	switch n.Kind {
	case NoticeRestored:
		return i18n.T("terminal.restored")
	case NoticeExited:
		return fmt.Sprintf(i18n.T("terminal.exited"), n.Code)
	case NoticeExitedNoCode:
		return i18n.T("terminal.exitedNoCode")
	case NoticeAttachFailed:
		return i18n.T("terminal.attachFailed") + n.Message
	case NoticeCloseFailed:
		return i18n.T("terminal.closeFailed") + n.Message
	case NoticeTabsFailed:
		return i18n.T("terminal.tabsFailed") + n.Message
	case NoticeNotLive:
		return i18n.T("terminal.notLive")
	case NoticeOpFailed:
		return i18n.T("terminal.opFailed") + n.Message
	case NoticeUploadFailed:
		return i18n.T("terminal.uploadFailed") + n.Message
	case NoticeReopenFailed:
		return i18n.T("terminal.reopenFailed") + n.Message
	}
	return ""
}
