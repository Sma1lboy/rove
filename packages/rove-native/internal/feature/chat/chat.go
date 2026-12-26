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
	"rove-native/internal/state"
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
	title := func() string {
		if t, ok := selectedTask(app); ok {
			return t.Name()
		}
		return ""
	}
	branch := func() string {
		t, ok := selectedTask(app)
		if !ok || t.Branch == "" || t.Branch == slug(t.Name()) {
			return ""
		}
		return t.Branch
	}
	ui.Row().Style(s.Height(44), s.Width(s.Fill), s.Padding(0, 16), s.Gap(10), s.Align(s.Center)).Children(func() {
		ui.Text(title).Style(s.FontSize(14), s.FontWeight(s.Medium), s.TextColor(s.Palette.Text), s.SingleLine(true))
		ui.Show(func() bool { return branch() != "" }, func() {
			ui.Text(branch).Style(
				s.Font("monospace"), s.FontSize(12), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}, func() {})
	})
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
		ui.Show(func() bool { return m.Older.Get() != "" }, func() {
			ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center), s.Padding(8, 0, 0, 0)).Children(func() {
				ui.Button(func() string {
					if m.LoadingOlder.Get() {
						return i18n.T("chat.loadingOlder")
					}
					return i18n.T("chat.loadOlder")
				}).Key("chat-load-older").Disabled(func() bool { return m.LoadingOlder.Get() }).OnClick(m.LoadOlder).
					Style(s.FontSize(12), s.Padding(4, 12), s.Radius(999))
			})
		}, func() {})
		ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			ui.Show(func() bool { return m.Status.Get() == StatusReady }, func() {
				threadList(app, m)
			}, func() {})
			ui.Show(func() bool { return m.Status.Get() == StatusLoading }, func() {
				ui.Column().Style(s.Grow(1), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
					ui.Spinner()
				})
			}, func() {})
			ui.Show(func() bool { return m.Status.Get() == StatusEmpty }, func() {
				centered(app, func() string { return i18n.T("chat.noTranscript") })
			}, func() {})
			ui.Show(func() bool { return m.Status.Get() == StatusError }, func() {
				ui.Column().Style(s.Grow(1), s.Align(s.Center), s.Justify(s.Center), s.Gap(8)).Children(func() {
					ui.Text(func() string { return i18n.T("chat.loadFailed") }).Style(s.FontSize(14), s.TextColor(s.Palette.Text))
					ui.Text(func() string { return m.ErrMsg.Get() }).Style(
						s.FontSize(12), s.MaxWidth(420), s.TextAlign(s.Center),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
					ui.Button(func() string { return i18n.T("chat.retry") }).Key("chat-retry").OnClick(m.Retry).Style(s.FontSize(13))
				})
			}, func() {})
		})
	})
}

func centered(app *state.App, label func() string) {
	ui.Column().Style(s.Grow(1), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
		ui.Text(label).Style(s.FontSize(13), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
	})
}

func threadList(app *state.App, m *Model) {
	ui.List(m.Entries, func(e *Entry) string { return e.Key }, func(e *Entry, _ ui.ListRow) {
		ui.Column().Style(s.Width(s.Fill), s.Align(s.Center)).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.MaxWidth(768)).Children(func() {
				entryRow(app, m, e)
			})
		})
	}).RowStyle(s.Padding(2, 0)).Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Padding(12, 12, 16, 12), s.Gap(16),
	).FollowEnd().FollowAnimation(ui.Smooth)
}

func entryRow(app *state.App, m *Model, e *Entry) {
	switch e.Role {
	case "user":
		opacity := float32(1)
		if e.Pending {
			opacity = 0.7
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
					s.FontSize(14), s.LineHeight(1.5),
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
				s.FontSize(14), s.LineHeight(1.5),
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
	ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
		ui.Text(lead).Style(
			s.Font("monospace"), s.FontSize(12),
			s.TextColor(func() s.Color {
				if t.Failed {
					return app.Palette.Get().Error
				}
				return app.Palette.Get().Subtle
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
	})
}

func composer(app *state.App, m *Model) {
	h := m.composerHandle()
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(8, 6, 16, 6), s.Align(s.Center),
	).Children(func() {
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
				Placeholder(func() string { return i18n.T("chat.placeholder") }).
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
					s.Width(s.Fill), s.MinHeight(0), s.Padding(11, 18, 11, 14),
					s.FontSize(16), s.LineHeight(1.375),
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
						s.FontSize(13), s.TextColor(s.Palette.Accent),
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
