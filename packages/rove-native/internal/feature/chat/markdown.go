package chat

import (
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
)

func (m *Model) codeBlock(b *markdown.CodeBlockView) {
	if kind := cardLang(b.Language); kind != "" {
		m.cardView(b, kind)
		return
	}
	m.plainCode(b)
}

func (m *Model) plainCode(b *markdown.CodeBlockView) {
	app := m.app
	c := ui.Current()
	hovered := ui.NewSignal(false)
	focused := ui.NewSignal(false)
	copied := ui.NewSignal(false)
	var cancel func()
	ui.OnCleanup(func() {
		if cancel != nil {
			cancel()
		}
	})
	code := func() string { return strings.TrimSuffix(b.Code(), "\n") }
	ui.Row().Style(s.Width(s.Fill), s.Gap(2), s.Align(s.Start)).OnHover(hovered.Set).Children(func() {
		ui.Column().Style(
			s.Grow(1), s.MinWidth(0), s.Width(s.Fill),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
			s.BorderWidth(1),
			s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Radius(6),
			s.Overflow(s.Clip),
		).Children(func() {
			ui.Column().Style(
				s.Width(s.Fill), s.Overflow(s.ScrollX),
			).Children(func() {
				ui.Column().Style(
					s.Padding(6, 8, 2, 8), s.NoShrink(true), s.Align(s.Start),
				).Children(func() {
					ui.Text(code).Selectable().Style(
						s.Font("monospace"), s.FontSize(metaSize(app)), s.LineHeight(1.45), s.NoWrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
				})
			})
		})
		ui.Row().Style(
			s.Width(28), s.Height(28), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center),
			s.Radius(999), s.Cursor(s.CursorPointer),
			s.Opacity(func() float32 {
				if hovered.Get() || focused.Get() || copied.Get() {
					return 1
				}
				return 0
			}),
			s.Background(func() s.Color {
				if hovered.Get() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			}),
		).Role(ui.RoleButton).Label(i18n.T("chat.copyCode")).Tooltip(i18n.T("chat.copyCode")).
			Focusable().OnFocus(focused.Set).OnClick(func() {
			if c == nil {
				return
			}
			c.WriteClipboard(code())
			copied.Set(true)
			if cancel != nil {
				cancel()
			}
			cancel = c.After(2*time.Second, func() { copied.Set(false) })
		}).Children(func() {
			ui.Show(copied, func() {
				icons.Icon("check").Style(s.Width(14), s.Height(14), s.TextColor(func() s.Color {
					return app.Palette.Get().Accent
				}))
			}, func() {
				icons.Icon("copy").Style(s.Width(14), s.Height(14), s.TextColor(func() s.Color {
					if hovered.Get() {
						return app.Palette.Get().Ink
					}
					return app.Palette.Get().Muted
				}))
			})
		})
	})
}
