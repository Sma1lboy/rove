package chat

import (
	"path/filepath"
	"strings"
	"sync"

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

func Register(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID:    "chat",
		Title: func() string { return i18n.T("chat.pageTitle") },
		Icon:  "message",
		View:  View,
	})
}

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
	}
	ui.WatchFunc(func() theme.Palettes { return app.Palettes.Get() }, func(pals, _ theme.Palettes) {
		m.applyPalettes(pals)
	}, func(a, b theme.Palettes) bool { return a == b })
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
	})
}

func panel(app *state.App, m *Model) {
	m.setMarkdownTheme()
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Background(s.Palette.Background),
	).Children(func() {
		header(app)
		thread(app, m)
		composer(app, m)
	})
}

func selectedTask(app *state.App) (bridge.TaskRow, bool) {
	return app.SelectedTask()
}

func header(app *state.App) {
	isConversation := func() bool {
		t, ok := selectedTask(app)
		return ok && t.Connector == "bot-chat"
	}
	botLabel := func() string {
		t, ok := selectedTask(app)
		if !ok {
			return ""
		}
		if t.ParentTaskID != "" {
			for _, p := range app.Tasks.Get() {
				if p.ID == t.ParentTaskID {
					return p.Name()
				}
			}
		}
		return ""
	}
	title := func() string {
		if t, ok := selectedTask(app); ok {
			return t.Name()
		}
		return ""
	}
	ui.Show(isConversation, func() {
		ui.Row().Style(
			s.Position(s.Absolute), s.Top(0), s.ZIndex(20),
			s.MaxWidth(576), s.Height(36), s.PaddingTop(7), s.Gap(4), s.Align(s.Center),
			s.PaddingRight(8),
			s.Left(func() float32 {
				if app.SidebarOpen.Get() {
					return 16
				}
				return 112
			}),
			s.Background(func() s.Color { return app.Palette.Get().Paper }),
		).Children(func() {
			ui.Show(func() bool { return botLabel() != "" }, func() {
				ui.Row().Style(
					s.Height(28), s.Padding(0, 6), s.Gap(8), s.Align(s.Center), s.Radius(6), s.NoShrink(true),
					s.Background(func() s.Color { return app.Palette.Get().Paper }),
				).Children(func() {
					icons.Icon("ghost").Style(
						s.Width(16), s.Height(16),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
					ui.Text(botLabel).Style(
						s.FontSize(14), s.SingleLine(true), s.Shrink(1), s.MinWidth(0),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
				ui.Text("/").Style(
					s.FontSize(14), s.SingleLine(true), s.NoShrink(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			}, func() {})
			ui.Text(title).Style(
				s.FontSize(14), s.FontWeight(s.Semibold), s.SingleLine(true), s.Shrink(1), s.MinWidth(0),
				s.Padding(0, 4),
				s.Background(func() s.Color { return app.Palette.Get().Paper }),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
	}, func() {})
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
					s.FontSize(12), s.Grow(1),
					s.TextColor(func() s.Color { return app.Palette.Get().Error }),
				)
				ui.Show(func() bool { return !m.SubRetrying.Get() }, func() {
					ui.Button(func() string { return i18n.T("chat.retry") }).Key("chat-sub-retry").OnClick(m.Resubscribe).
						Style(s.FontSize(12), s.FontWeight(s.Medium), s.Height(28), s.Padding(0, 12), s.Radius(8))
				}, func() {})
			})
		}, func() {})
		ui.Show(func() bool { return m.Older.Get() != "" && (m.OlderStalled.Get() || m.OlderTop.Get()) }, func() {
			ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center)).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.MaxWidth(768), s.Padding(8, 12)).Children(func() {
					ui.Button(func() string { return i18n.T("chat.loadOlder") }).Key("chat-load-older").OnClick(m.LoadOlder).
						Style(s.FontSize(12), s.FontWeight(s.Medium), s.Height(28), s.Padding(0, 12), s.Radius(8))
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
						}).Style(s.FontSize(12), s.Padding(8, 0), s.TextColor(func() s.Color { return app.Palette.Get().Error }))
						ui.Row().Style(s.Padding(8, 0)).Children(func() {
							ui.Button(func() string { return i18n.T("chat.retry") }).Key("chat-retry").OnClick(m.Retry).
								Style(s.FontSize(12), s.FontWeight(s.Medium), s.Height(28), s.Padding(0, 12), s.Radius(8))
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
				s.FontSize(12), s.Padding(8, 12),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		})
	})
}

func terminalView(app *state.App, m *Model) {
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Text(func() string { return i18n.T("chat.terminalNoHistory") }).Style(
			s.FontSize(12), s.Padding(8, 12),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		ui.ScrollView().Style(
			s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(0, 12, 12, 12),
		).Children(func() {
			ui.Text(func() string { return strings.Join(m.Terminal.Get(), "\n") }).Selectable().Style(
				s.Font("monospace"), s.FontSize(12), s.LineHeight(1.45),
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
		holder.Children(func() {
			list = ui.List(m.Entries, func(e *Entry) string { return e.Key }, func(e *Entry, _ ui.ListRow) {
				ui.Column().Style(s.Width(s.Fill), s.Align(s.Center)).Children(func() {
					ui.Column().Style(s.Width(s.Fill), s.MaxWidth(768)).Children(func() {
						entryRow(app, m, e)
					})
				})
			}).RowStyle(s.Padding(2, 0)).Style(
				s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
				s.Padding(12, 12, 16, 12), s.Gap(16),
			).FollowEnd().FollowAnimation(ui.Smooth)
			previous = list
			if preserve {
				list.ScrollTo(first, s.Start)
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

func entryRow(app *state.App, m *Model, e *Entry) {
	switch e.Role {
	case "user":
		opacity := float32(1)
		if e.Pending {
			opacity = 0.6
		}
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.End)).Children(func() {
			ui.Box().Style(
				s.MaxWidth(s.Percent(88)),
				s.Padding(8, 16),
				s.Radius(12),
				s.Opacity(opacity),
				s.Background(func() s.Color { return app.Palette.Get().Inset }),
			).Children(func() {
				ui.Text(e.Text).Selectable().Style(
					s.FontSize(13), s.LineHeight(1.5),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			})
		})
	case "system":
		ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
			ui.Text(func() string { return i18n.T("chat.systemLabel") }).Style(
				s.FontSize(12), s.FontWeight(s.Medium),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			ui.Text(e.Text).Selectable().Style(
				s.FontSize(13), s.LineHeight(1.5),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
	default:
		ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
			markdown.Stream(e.Text, e.Done, &m.md)
			ui.For(e.Tools, func(t Tool) string { return t.CallID }, func(t Tool) {
				data := feature.ToolData{
					CallID:   t.CallID,
					Name:     t.Name,
					Summary:  t.Summary,
					Input:    t.Input,
					Output:   t.Output,
					Failed:   t.Failed,
					Declined: t.Declined,
					Running:  t.Running,
				}
				if m.registry != nil {
					if renderer, ok := m.registry.Tool(t.Name); ok {
						renderer.View(app, data)
						return
					}
				}
				toolRow(app, data)
			})
		})
	}
}

func toolRow(app *state.App, t feature.ToolData) {
	lead := "·"
	if t.Failed {
		lead = "✕"
	}
	ui.Row().Style(s.Width(s.Fill), s.MinHeight(28), s.Gap(8), s.Align(s.Center)).Children(func() {
		ui.Text(lead).Style(
			s.Font("monospace"), s.FontSize(12), s.Width(16), s.TextAlign(s.Center),
			s.TextColor(func() s.Color {
				if t.Failed {
					return app.Palette.Get().Error
				}
				return app.Palette.Get().Muted
			}),
		)
		ui.Text(t.Name).Style(
			s.Font("monospace"), s.FontSize(12),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		if t.Summary != "" {
			ui.Text(t.Summary).Style(
				s.Font("monospace"), s.FontSize(12), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		}
		if t.Failed {
			ui.Text(func() string { return i18n.T("chat.failed") }).Style(
				s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Error }),
			)
		}
	})
}

func composer(app *state.App, m *Model) {
	h := m.composerHandle()
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(4, 12, 20, 12), s.Gap(6), s.Align(s.Center),
	).Children(func() {
		if m.registry != nil {
			for _, area := range m.registry.ComposerAreas() {
				a := area
				ui.Column().Style(s.Width(s.Fill), s.MaxWidth(784)).Children(func() {
					a.View(app, h)
				})
			}
		}
		composerBox(app, m, h)
	})
}

func composerBox(app *state.App, m *Model, h feature.ComposerHandle) {
	ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center)).OnFileDrop(func(files []string) {
		for _, path := range files {
			m.AddAttachment(feature.Attachment{Name: filepath.Base(path), Path: path})
		}
	}).Children(func() {
		ui.Column().Style(
			s.Width(s.Fill), s.MaxWidth(784), s.Padding(2), s.Radius(12),
			s.BorderWidth(1), s.BorderColor(s.Palette.Border),
			s.FocusWithin(s.BorderColor(s.Palette.BorderStrong)),
			s.Background(func() s.Color {
				p := app.Palette.Get()
				return p.Inset.Mix(p.Paper, 0.4)
			}),
		).Children(func() {
			last := m.Draft.Peek()
			ta := ui.TextAreaBase(m.Draft)
			m.editor = ta
			ta.Lines(1, 8).
				Placeholder(func() string { return i18n.T("chat.placeholder") }).
				OnTextKey(func(k ui.TextKey) bool {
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
						m.Send()
						if k.Text() != "" {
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
					if typed == "" || m.registry == nil {
						return
					}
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
				}).
				Style(
					s.Width(s.Fill), s.MinHeight(0), s.Padding(11, 13, 11, 13),
					s.FontSize(16), s.LineHeight(1.375),
					s.TextColor(s.Palette.Text),
					s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
					s.Background(s.Transparent), s.BorderWidth(0), s.Radius(0),
				).
				Key("composer-input").
				Label(func() string { return i18n.T("chat.placeholder") }).
				Ref(&m.input).
				Focus()
			ui.Row().Style(s.Width(s.Fill), s.Padding(0, 8, 8, 13), s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Text(func() string { return i18n.T("chat.enterHint") }).Style(
					s.FontSize(12), s.Grow(1), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
				if m.registry != nil {
					for _, control := range m.registry.ComposerControls() {
						c := control
						c.View(app, h)
					}
				}
				ui.PrimaryButton(func() string { return i18n.T("chat.send") }).
					Key("composer-send").
					Disabled(func() bool {
						return strings.TrimSpace(m.Draft.Get()) == "" || m.Sending.Get() || app.Conn.Get().Status != state.Open
					}).
					OnClick(m.Send).
					Style(
						s.Height(32), s.Radius(999), s.Padding(0, 14), s.FontSize(13),
						s.Disabled(s.Background(s.Palette.Surface), s.TextColor(s.Palette.TextMuted)),
					)
			})
		})
	})
}

func emptyState(app *state.App) {
	ui.Column().Style(
		s.Width(s.Fill), s.Height(s.Fill), s.Align(s.Center), s.Justify(s.Center), s.Gap(6),
	).Children(func() {
		ui.Text(func() string { return i18n.T("sessions.selectOne") }).Style(
			s.FontSize(16), s.FontWeight(s.Medium), s.TextColor(s.Palette.Text),
		)
		ui.Text(func() string { return i18n.T("sessions.selectHint") }).Style(
			s.FontSize(13), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	})
}
