package browser

import (
	"slices"
	"strings"
	"time"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type dragState struct {
	id    *ui.Signal[string]
	moved *ui.Signal[bool]
	drop  *ui.Signal[int]
	start float32
}

func viewBrowser(app *state.App, _ *feature.Registry) {
	m := managerFor(app)
	m.setContext(ui.Current())
	win := mygo.CurrentWindow()
	if win != nil && m.window == nil {
		m.window = win
	}
	m.startIPC()
	ui.Watch(app.Palettes.Get, func(_, _ theme.Palettes) {
		for _, sess := range m.sessions {
			for _, t := range sess.list() {
				m.applyTheme(t.view)
			}
		}
	})
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		ui.DynamicOn(app.Selected.Get, func(taskID string) {
			if taskID == "" {
				ui.Column().Style(s.Grow(1), s.Width(s.Fill), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
					ui.Text(func() string { return i18n.T("browser.noSession") }).Style(
						s.FontSize(13), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
				return
			}
			sess := m.sessionFor(taskID)
			browserBody(app, m, win, sess)
		})
	})
}

func browserBody(app *state.App, m *manager, win *mygo.Window, sess *sessionState) {
	drag := &dragState{
		id:    ui.NewSignal(""),
		moved: ui.NewSignal(false),
		drop:  ui.NewSignal(-1),
	}
	tabEls := map[string]ui.Element{}
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Padding(6, 6, 6, 6), s.Gap(6),
	).Children(func() {
		tabStrip(app, m, sess, drag, tabEls)
		ui.DynamicOn(sess.active.Get, func(id string) {
			t := sess.find(id)
			if t == nil {
				return
			}
			ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Gap(6)).Children(func() {
				addressRow(app, m, t)
				permissionBanner(app, m, t)
				handoffBanner(app, m, t)
				stageArea(app, m, win, t)
			})
		})
	})
}

func tabStrip(app *state.App, m *manager, sess *sessionState, drag *dragState, tabEls map[string]ui.Element) {
	ui.Row().Style(
		s.Height(30), s.Width(s.Fill), s.Gap(2), s.Align(s.Center),
	).Children(func() {
		ui.Row().Style(
			s.Grow(1), s.MinWidth(0), s.Height(s.Fill), s.Gap(2), s.Align(s.Center),
			s.Overflow(s.ScrollX),
		).ScrollbarStyle(ui.ScrollbarStyle{TrackWidth: 0, ThumbWidth: 0}).Children(func() {
			ui.For(sess.tabs, func(t *tabState) string { return t.id }, func(t *tabState) {
				tabItem(app, m, sess, t, drag, tabEls)
			})
		})
		newTabButton(app, m, sess)
	})
}

func tabItem(app *state.App, m *manager, sess *sessionState, t *tabState, drag *dragState, tabEls map[string]ui.Element) {
	hovered := ui.NewSignal(false)
	focused := ui.NewSignal(false)
	active := func() bool { return sess.active.Get() == t.id }
	label := func() string { return tabLabelLive(t) }
	selectTab := func() { m.setActive(sess, t.id) }
	closeTab := func() { m.closeTab(sess, t.id) }
	onPointer := func(ev ui.PointerEvent) {
		switch ev.Kind {
		case ui.PointerPress:
			if ev.Button == 0 {
				drag.id.Set(t.id)
				drag.moved.Set(false)
				drag.start = ev.Window.X
				if idx := slices.IndexFunc(sess.list(), func(x *tabState) bool { return x == t }); idx >= 0 {
					drag.drop.Set(idx)
				}
			}
		case ui.PointerMove:
			if drag.id.Peek() == t.id && ev.Button == 0 {
				if abs32(ev.Window.X-drag.start) > 4 {
					drag.moved.Set(true)
				}
				if drag.moved.Peek() {
					drag.drop.Set(dropIndexAt(ev.Window.X, sess, tabEls))
				}
			}
		case ui.PointerRelease, ui.PointerCancel:
			if drag.id.Peek() == t.id {
				moved := drag.moved.Peek()
				drop := drag.drop.Peek()
				drag.id.Set("")
				drag.moved.Set(false)
				drag.drop.Set(-1)
				if ev.Kind == ui.PointerRelease && moved {
					m.moveTab(sess, t.id, drop)
				}
			}
		}
	}
	row := ui.Box().Key("browser-tab-row:" + t.id).
		OnHover(hovered.Set).
		OnFocus(func(f bool) { focused.Set(f) }).
		OnPointer(onPointer)
	row.Style(
		s.Height(28), s.MinWidth(58), s.MaxWidth(168),
		s.Direction(s.Horizontal), s.Align(s.Center), s.Radius(8), s.NoShrink(false), s.Overflow(s.Clip),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if drag.id.Get() != "" && drag.moved.Get() {
				if drag.id.Get() == t.id {
					return p.AccentSoft
				}
				if idx := slices.IndexFunc(sess.list(), func(x *tabState) bool { return x == t }); idx >= 0 && drag.drop.Get() == idx {
					return p.AccentSoft.Alpha(0.55)
				}
			}
			if hovered.Get() {
				return p.Hover
			}
			return s.Transparent
		}),
	).Children(func() {
		main := ui.Box().Key("browser-tab:" + t.id).Label(label).KeepFocus().
			Focusable().Role(ui.RoleButton).
			OnPointer(onPointer).
			OnClick(selectTab).
			OnKey(func(ev ui.KeyEvent) bool {
				if ev.Mods == 0 && (ev.Key == ui.KeyEnter || ev.Key == ui.KeySpace) {
					selectTab()
					return true
				}
				return false
			})
		main.Style(
			s.Grow(1), s.MinWidth(0), s.Height(s.Fill),
			s.Direction(s.Horizontal), s.Align(s.Center), s.Padding(0, 4, 0, 8),
			s.Cursor(s.CursorPointer),
		).Children(func() {
			ui.Text(label).Style(
				s.FontSize(12), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
				s.Dynamic(func() s.Attr {
					if active() {
						return s.FontWeight(s.Medium)
					}
					return s.FontWeight(s.Regular)
				}),
				s.TextColor(func() s.Color {
					p := app.Palette.Get()
					if active() {
						return p.Ink
					}
					return p.Muted
				}),
			)
		})
		close := ui.Box().Key("browser-tab-close:" + t.id).
			Label(func() string { return i18n.T("browser.closeTab") }).
			Tooltip(func() string { return i18n.T("browser.closeTab") }).
			Focusable().Role(ui.RoleButton).
			OnClick(closeTab).
			OnKey(func(ev ui.KeyEvent) bool {
				if ev.Mods == 0 && (ev.Key == ui.KeyEnter || ev.Key == ui.KeySpace) {
					closeTab()
					return true
				}
				return false
			})
		close.Style(
			s.Width(18), s.Height(18), s.MarginRight(3), s.Radius(999), s.NoShrink(true),
			s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
			s.Background(s.Transparent),
			s.Opacity(func() float32 {
				if active() || hovered.Get() || focused.Get() {
					return 1
				}
				return 0.45
			}),
			s.Hover(s.Background(s.Palette.Accent), s.TextColor(s.Palette.AccentText)),
		).Children(func() {
			icons.Icon("close").Style(
				s.Width(11), s.Height(11),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		})
	})
	tabEls[t.id] = row
}

func abs32(v float32) float32 {
	if v < 0 {
		return -v
	}
	return v
}

func dropIndexAt(x float32, sess *sessionState, els map[string]ui.Element) int {
	tabs := sess.list()
	if len(tabs) == 0 {
		return 0
	}
	for i, tab := range tabs {
		el := els[tab.id]
		if !el.Valid() {
			continue
		}
		b := el.Bounds()
		if x < b.X+b.W/2 {
			return i
		}
	}
	return len(tabs) - 1
}

func sharedIcon(name string) *ui.SVG {
	svg, _ := icons.Lookup(name)
	return svg
}

func newTabButton(app *state.App, m *manager, sess *sessionState) {
	browserIconButton(app, "browser-new-tab", sharedIcon("add"), func() string { return i18n.T("browser.newTabLabel") },
		nil, nil, func() {
			if t, err := m.newTab(sess, "", ownerHuman, true); err == nil && t != nil {
				if sess.active.Peek() == t.id {
					// active signal drives the address bar and stage
					m.save()
				}
			}
		})
}

func addressRow(app *state.App, m *manager, t *tabState) {
	st := func() tabView { return t.state.Get() }
	focused := ui.NewSignal(false)
	ui.Row().Style(
		s.Height(30), s.Width(s.Fill), s.Gap(2), s.Align(s.Center),
	).Children(func() {
		browserIconButton(app, "browser-back", sharedIcon("chevron-left"), func() string { return i18n.T("browser.back") },
			func() bool { return !st().CanBack }, nil, func() { m.goBack(t) })
		browserIconButton(app, "browser-forward", sharedIcon("chevron-right"), func() string { return i18n.T("browser.forward") },
			func() bool { return !st().CanForward }, nil, func() { m.goForward(t) })
		loading := func() bool { return st().Loading }
		reloadLabel := func() string {
			if loading() {
				return i18n.T("browser.stop")
			}
			return i18n.T("browser.reload")
		}
		reloadBtn := ui.Box().Key("browser-reload").Label(reloadLabel).Tooltip(reloadLabel).
			Focusable().Role(ui.RoleButton).
			OnClick(func() {
				if loading() {
					m.stop(t)
				} else {
					m.reload(t)
				}
			}).
			OnKey(func(ev ui.KeyEvent) bool {
				if ev.Mods == 0 && (ev.Key == ui.KeyEnter || ev.Key == ui.KeySpace) {
					if loading() {
						m.stop(t)
					} else {
						m.reload(t)
					}
					return true
				}
				return false
			})
		reloadBtn.Style(iconButtonStyle(app, false)).Children(func() {
			ui.Show(loading, func() {
				ui.Icon(stopSVG).Style(s.Width(13), s.Height(13), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
			}, func() {
				ui.Icon(refreshSVG).Style(s.Width(14), s.Height(14), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
			})
		})
		addressInput(app, m, t, focused)
		ui.Show(func() bool { return st().URL != "" }, func() {
			owner := func() string { return st().Owner }
			pillLabel := func() string {
				if owner() == ownerAgent {
					return i18n.T("browser.takeControl")
				}
				return i18n.T("browser.handToAgent")
			}
			ui.Box().Key("browser-handoff").Label(pillLabel).Tooltip(pillLabel).
				KeepFocus().Focusable().Role(ui.RoleButton).
				OnClick(func() {
					if owner() == ownerAgent {
						m.handoff(t, ownerHuman, "")
					} else {
						m.handoff(t, ownerAgent, "")
					}
				}).
				OnKey(func(ev ui.KeyEvent) bool {
					if ev.Mods == 0 && (ev.Key == ui.KeyEnter || ev.Key == ui.KeySpace) {
						if owner() == ownerAgent {
							m.handoff(t, ownerHuman, "")
						} else {
							m.handoff(t, ownerAgent, "")
						}
						return true
					}
					return false
				}).
				Style(
					s.Height(26), s.Padding(0, 8), s.Radius(8), s.NoShrink(true),
					s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
					s.Background(func() s.Color {
						p := app.Palette.Get()
						if owner() == ownerAgent {
							return p.AccentSoft
						}
						return p.Inset
					}),
					s.Hover(s.Background(s.Palette.SurfaceHover)),
				).Children(func() {
				ui.Text(pillLabel).Style(
					s.FontSize(12), s.SingleLine(true), s.NoWrap(true),
					s.TextColor(func() s.Color {
						p := app.Palette.Get()
						if owner() == ownerAgent {
							return p.Accent
						}
						return p.Muted
					}),
				)
			})
			ui.Show(func() bool { return t.viewSig.Get() != nil }, func() {
				browserIconButton(app, "browser-devtools", devToolsSVG, func() string { return i18n.T("browser.devTools") },
					nil, func() bool { return st().DevToolsOpen }, func() { m.toggleDevTools(t) })
			}, func() {})
			browserIconButton(app, "browser-open-external", sharedIcon("external-link"), func() string { return i18n.T("browser.openExternal") },
				nil, nil, func() {
					if u := st().URL; u != "" {
						ui.Current().OpenURL(u)
					}
				})
		}, func() {})
	})
}

func addressInput(app *state.App, m *manager, t *tabState, focused *ui.Signal[bool]) {
	st := func() tabView { return t.state.Get() }
	ti := ui.TextInputBase(t.addr)
	ti.Placeholder(func() string { return i18n.T("browser.placeholder") })
	ti.Key("browser-address")
	ti.Label(func() string { return i18n.T("browser.address") })
	ti.OnChange(func() { t.editing = true })
	ti.OnSubmit(func() {
		raw := strings.TrimSpace(t.addr.Peek())
		t.editing = false
		if raw == "" {
			m.updateTab(t, func(tv *tabView) { tv.Problem = "" })
			return
		}
		normalized, problem := normalizeURL(raw)
		if problem != "" {
			m.updateTab(t, func(tv *tabView) { tv.Problem = normalizeProblem(problem) })
			return
		}
		t.addr.Set(normalized)
		if normalized == st().URL {
			m.reload(t)
			return
		}
		m.loadURL(t, normalized)
	})
	ti.OnTextKey(func(k ui.TextKey) bool {
		if k.Key == ui.KeyEscape && k.Mods == 0 {
			t.editing = false
			t.addr.Set(st().URL)
			m.updateTab(t, func(tv *tabView) { tv.Problem = "" })
			return true
		}
		return false
	})
	el := ti.Element.OnFocus(func(f bool) {
		focused.Set(f)
		if f {
			t.editing = true
		} else {
			t.editing = false
			t.addr.Set(st().URL)
		}
	})
	el.Style(
		s.Height(28), s.Grow(1), s.MinWidth(0), s.Padding(5, 9, 5, 9), s.Radius(8),
		s.Font("monospace"), s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.BorderWidth(1),
		s.BorderColor(func() s.Color {
			p := app.Palette.Get()
			if st().Problem != "" {
				return p.Error
			}
			if focused.Get() {
				return p.LineActive
			}
			return p.LineFaint
		}),
	)
}

func permissionBanner(app *state.App, m *manager, t *tabState) {
	askText := func() string {
		req := t.perm.Get()
		names := make([]string, 0, len(req.Perms))
		for _, p := range req.Perms {
			key := "browser.perm." + p
			if i18n.Has(i18n.Current(), key) {
				names = append(names, i18n.T(key))
			} else {
				names = append(names, p)
			}
		}
		ask := strings.ReplaceAll(i18n.T("browser.permissionAsk"), "{origin}", req.Origin)
		ask = strings.ReplaceAll(ask, "{perms}", strings.Join(names, ", "))
		return ask + " " + i18n.T("browser.permissionReload")
	}
	ui.Show(func() bool { return len(t.perm.Get().Perms) > 0 }, func() {
		ui.Column().Style(
			s.Width(s.Fill), s.Gap(6), s.Padding(8, 10, 8, 10), s.Radius(8),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
		).Children(func() {
			ui.Text(func() string { return i18n.T("browser.permissionTitle") }).Style(
				s.FontSize(12), s.FontWeight(s.Medium), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Text(askText).Style(
				s.FontSize(12), s.LineHeight(1.45), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			ui.Row().Style(s.Gap(6), s.Align(s.Center)).Children(func() {
				primaryButton(app, "browser-perm-allow", func() string { return i18n.T("browser.permissionAllow") }, func() {
					m.answerPermission(t, true)
				})
				secondaryButton(app, "browser-perm-deny", func() string { return i18n.T("browser.permissionDeny") }, func() {
					m.answerPermission(t, false)
				})
			})
		})
	}, func() {})
}

func handoffBanner(app *state.App, m *manager, t *tabState) {
	ui.Show(func() bool {
		v := t.state.Get()
		return v.Owner == ownerHuman && v.HandoffReason != "" && !v.HandoffDismissed
	}, func() {
		ui.Row().Style(
			s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Padding(6, 8, 6, 10), s.Radius(8),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
		).Children(func() {
			ui.Text(func() string {
				return i18n.T("browser.handoffBanner") + " · " + t.state.Get().HandoffReason
			}).Style(
				s.FontSize(12), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			primaryButton(app, "browser-handoff-back", func() string { return i18n.T("browser.handBackToAgent") }, func() {
				m.handoff(t, ownerAgent, "")
			})
			browserIconButton(app, "browser-handoff-dismiss", sharedIcon("close"), func() string { return i18n.T("browser.dismiss") },
				nil, nil, func() {
					m.updateTab(t, func(tv *tabView) { tv.HandoffDismissed = true })
				})
		})
	}, func() {})
}

func stageArea(app *state.App, m *manager, win *mygo.Window, t *tabState) {
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Radius(8), s.Overflow(s.Clip),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		ui.Show(func() bool { return t.state.Get().Problem != "" }, func() {
			errorCard(app, t.state.Peek().Problem, func() string { return t.state.Peek().URL }, nil)
		}, func() {
			ui.Show(func() bool { return t.state.Get().Error != "" }, func() {
				msg := strings.ReplaceAll(i18n.Peek("browser.loadFailed"), "{error}", t.state.Peek().Error)
				errorCard(app, msg, func() string { return t.state.Peek().URL }, func() { m.reload(t) })
			}, func() {
				ui.Show(func() bool { return t.state.Get().URL == "" }, func() {
					blankPage(app)
				}, func() {
					pageStage(app, m, win, t)
				})
			})
		})
	})
}

func pageStage(app *state.App, m *manager, win *mygo.Window, t *tabState) {
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		progressBar(app, func() bool { return t.state.Get().Loading })
		ui.Show(func() bool { return t.viewSig.Get() != nil }, func() {
			ui.WebView(t.viewSig.Peek()).Style(s.Grow(1), s.Width(s.Fill), s.MinHeight(0))
		}, func() {
			ui.Column().Style(s.Grow(1), s.Width(s.Fill), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
				ui.Text(func() string {
					if t.state.Get().Loading {
						return i18n.T("browser.loading")
					}
					return ""
				}).Style(s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
			})
		})
		ui.Effect(func() {
			_ = t.state.Get()
			if win != nil {
				ui.AfterFrame(func() {
					if v := viewerFor(m, win, t); v != nil {
						m.applyTheme(v)
					}
					m.ensureLoaded(win, t)
				})
			}
		})
	})
}

func progressBar(app *state.App, loading func() bool) {
	ui.Box().Style(
		s.Height(2), s.Width(s.Fill), s.NoShrink(true),
		s.Background(func() s.Color { return app.Palette.Get().LineFaint.Alpha(0.5) }),
		s.Overflow(s.Clip),
	).Children(func() {
		ui.Show(loading, func() {
			loop := ui.Loop(time.Second, ui.Linear)
			ui.Box().Style(
				s.Height(2), s.Width(s.Percent(38)), s.Background(func() s.Color { return app.Palette.Get().Accent }),
				s.Opacity(func() float32 { return 0.4 + 0.6*float32(1-loop.Get()) }),
			)
		}, func() {})
	})
}

func blankPage(app *state.App) {
	ui.Column().Style(s.Grow(1), s.Width(s.Fill), s.Align(s.Center), s.Justify(s.Center), s.Padding(24)).Children(func() {
		ui.Text(func() string { return i18n.T("browser.empty") }).Style(
			s.FontSize(13), s.LineHeight(1.5), s.MaxWidth(320), s.TextAlign(s.Center),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	})
}

func errorCard(app *state.App, message string, currentURL func() string, retry func()) {
	ui.Column().Style(s.Grow(1), s.Width(s.Fill), s.Align(s.Center), s.Justify(s.Center), s.Padding(24)).Children(func() {
		ui.Column().Style(
			s.MaxWidth(340), s.Gap(12), s.Padding(20, 20, 20, 20), s.Align(s.Center), s.Radius(12),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Background(func() s.Color { return app.Palette.Get().Surface }),
		).Children(func() {
			ui.Text(message).Style(
				s.FontSize(13), s.LineHeight(1.5), s.TextAlign(s.Center),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
				if retry != nil {
					primaryButton(app, "browser-retry", func() string { return i18n.T("browser.retry") }, retry)
				}
				if currentURL() != "" && retry != nil {
					secondaryButton(app, "browser-error-external", func() string { return i18n.T("browser.openExternal") }, func() {
						if u := currentURL(); u != "" {
							ui.Current().OpenURL(u)
						}
					})
				}
			})
		})
	})
}

func iconButtonStyle(app *state.App, active bool) s.Attr {
	if active {
		return s.Of(
			s.Width(26), s.Height(26), s.Radius(999), s.Padding(0), s.Shrink(0),
			s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color { return app.Palette.Get().AccentSoft }),
		)
	}
	return s.Of(
		s.Width(26), s.Height(26), s.Radius(999), s.Padding(0), s.Shrink(0),
		s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
		s.Background(s.Transparent),
		s.Hover(s.Background(s.Palette.SurfaceHover)),
	)
}

func browserIconButton(app *state.App, key string, svg *ui.SVG, label func() string, disabled func() bool, active func() bool, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	btn := ui.Box().Key(key).Label(label).Tooltip(label).KeepFocus().
		Focusable().Role(ui.RoleButton).
		OnHover(hovered.Set).
		OnClick(func() {
			if disabled != nil && disabled() {
				return
			}
			onClick()
		}).
		OnKey(func(ev ui.KeyEvent) bool {
			if ev.Mods == 0 && (ev.Key == ui.KeyEnter || ev.Key == ui.KeySpace) {
				if disabled != nil && disabled() {
					return true
				}
				onClick()
				return true
			}
			return false
		})
	if disabled != nil {
		btn.Disabled(disabled)
	}
	btn.Style(
		s.Width(26), s.Height(26), s.Radius(999), s.Padding(0), s.Shrink(0),
		s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if active != nil && active() {
				return p.AccentSoft
			}
			if hovered.Get() {
				return p.Hover
			}
			return s.Transparent
		}),
		s.Dynamic(func() s.Attr {
			if disabled != nil && disabled() {
				return s.Disabled(s.Opacity(0.4))
			}
			return s.Opacity(1)
		}),
	).Children(func() {
		ui.Icon(svg).Style(s.Width(15), s.Height(15), s.TextColor(func() s.Color {
			p := app.Palette.Get()
			if active != nil && active() {
				return p.Accent
			}
			return p.Muted
		}))
	})
	return btn
}

func primaryButton(app *state.App, key string, label func() string, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Key(key).Label(label).KeepFocus().Focusable().Role(ui.RoleButton).
		OnHover(hovered.Set).OnClick(onClick).
		OnKey(func(ev ui.KeyEvent) bool {
			if ev.Mods == 0 && (ev.Key == ui.KeyEnter || ev.Key == ui.KeySpace) {
				onClick()
				return true
			}
			return false
		}).
		Style(
			s.Height(28), s.Padding(0, 12), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
			s.FontSize(12), s.FontWeight(s.Medium), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				p := app.Palette.Get()
				if hovered.Get() {
					return p.AccentHover
				}
				return p.Accent
			}),
			s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
		).Children(func() {
		ui.Text(label)
	})
}

func secondaryButton(app *state.App, key string, label func() string, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Key(key).Label(label).KeepFocus().Focusable().Role(ui.RoleButton).
		OnHover(hovered.Set).OnClick(onClick).
		OnKey(func(ev ui.KeyEvent) bool {
			if ev.Mods == 0 && (ev.Key == ui.KeyEnter || ev.Key == ui.KeySpace) {
				onClick()
				return true
			}
			return false
		}).
		Style(
			s.Height(28), s.Padding(0, 10), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
			s.FontSize(12), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				p := app.Palette.Get()
				if hovered.Get() {
					return p.Hover
				}
				return p.Inset
			}),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		).Children(func() {
		ui.Text(label)
	})
}
