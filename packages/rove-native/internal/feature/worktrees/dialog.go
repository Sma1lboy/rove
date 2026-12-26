package worktrees

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type tone int

const (
	neutral tone = iota
	primary
	danger
)

func typeScale(app *state.App) theme.TypeScale {
	return theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
}

func dialog(app *state.App, open *ui.Signal[bool], key string, title func() string, content func()) {
	sz := typeScale(app)
	ui.Dialog(open, func(panel ui.Element) {
		panel.Key(key).Label(title).Style(
			s.Width(440), s.MaxWidth(s.Percent(100)), s.Padding(24), s.Gap(16), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		panel.Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Center)).Children(func() {
				ui.Text(title).Style(
					s.Grow(1), s.MinWidth(0), s.Wrap(true), s.FontSize(sz.Display), s.FontWeight(s.Semibold),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				iconButton(app, key+"-close", closeIcon).
					Label(func() string { return i18n.T("worktrees.close") }).
					OnClick(func() { open.Set(false) })
			})
			content()
		})
	})
}

func bodyStyle(app *state.App) s.Attr {
	return s.Of(
		s.FontSize(typeScale(app).Body), s.Wrap(true), s.LineHeight(1.5),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func codeSpans(text string) []ui.Span {
	var spans []ui.Span
	for i, part := range strings.Split(text, "`") {
		span := ui.Span{Text: part}
		if i%2 == 1 {
			span.Style = s.Font(theme.MonoFont)
		}
		spans = append(spans, span)
	}
	return spans
}

func errorLine(app *state.App, text func() string) {
	sz := typeScale(app)
	ui.Show(func() bool { return text() != "" }, func() {
		ui.Text(text).Selectable().Style(
			s.FontSize(sz.Meta), s.Wrap(true),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				return p.Error.Mix(p.Ink, 0.15)
			}),
		)
	}, func() {})
}

func actions(content func()) {
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Justify(s.End), s.Wrap(true)).Children(content)
}

func button(app *state.App, key, label string, kind tone) ui.Element {
	sz := typeScale(app)
	b := ui.Button(func() string { return i18n.T(label) }).Key(key)
	b.Style(
		s.MinHeight(32), s.Padding(4, 16), s.Radius(8), s.BorderWidth(1),
		s.FontSize(sz.Meta), s.FontWeight(s.Medium),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			switch kind {
			case primary:
				return p.Accent
			case danger:
				return p.Error
			}
			return p.Inset
		}),
		s.BorderColor(func() s.Color {
			p := app.Palette.Get()
			switch kind {
			case primary:
				return p.Accent
			case danger:
				return p.Error
			}
			return p.Line
		}),
		s.TextColor(func() s.Color {
			if kind == neutral {
				return app.Palette.Get().Ink
			}
			return app.Palette.Get().Paper
		}),
	)
	return b
}

func deleteDialog(app *state.App, m *Model) {
	title := func() string {
		if m.confirm.Get().Force {
			return i18n.T("worktrees.delete.forceTitle")
		}
		return i18n.T("worktrees.delete.confirmTitle")
	}
	dialog(app, m.confirmOn, "worktrees-delete-dialog", title, func() {
		ui.RichText(func() {
			ui.Spans(func() []ui.Span {
				c := m.confirm.Get()
				branch := c.Row.Branch
				if branch == "" {
					branch = c.Row.Path
				}
				if !c.Force {
					return codeSpans(tf("worktrees.delete.confirmBody", "branch", branch))
				}
				return codeSpans(tf("worktrees.delete.forceBody", "branch", branch) + "\n\n" +
					tf("worktrees.delete.forceReason", "reason", c.Reason))
			})
		}).Style(bodyStyle(app))
		errorLine(app, func() string { return m.confirm.Get().Err })
		actions(func() {
			button(app, "worktrees-confirm-cancel", "worktrees.cancel", neutral).
				OnClick(func() { m.confirmOn.Set(false) })
			confirm := button(app, "worktrees-confirm", "worktrees.delete.button", danger)
			confirm.OnClick(func() { m.confirmDelete(app) }).
				Disabled(func() bool { return m.confirm.Get().Busy }).AutoFocus()
			confirm.Style(s.Opacity(func() float32 {
				if m.confirm.Get().Busy {
					return 0.5
				}
				return 1
			}))
		})
	})
}
