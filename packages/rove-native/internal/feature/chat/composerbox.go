package chat

import (
	"path/filepath"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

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
