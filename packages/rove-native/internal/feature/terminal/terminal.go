package terminal

import (
	"fmt"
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

func (p *pane) build(app *state.App) {
	ui.Column().Style(
		s.Width(s.Fill), s.Height(s.Fill), s.Grow(1), s.MinHeight(0),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		p.body(app)
		p.interrupted(app)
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
		p.statusNotice(app)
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
