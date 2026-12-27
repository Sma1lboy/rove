package composer

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
)

func (sc *composerState) installToastViewport() {
	app := sc.app
	ui.ToastViewportBase(func(v ui.Element) {
		v.Style(
			s.Position(s.Absolute), s.Right(16),
			s.Bottom(func() float32 {
				if sc.cardH != nil {
					if h := sc.cardH(); h > 0 {
						return h + 32
					}
				}
				return 16
			}),
			s.Gap(8), s.Align(s.End),
		)
	}, func(t ui.ToastParts) {
		t.Root.Style(
			s.Direction(s.Horizontal), s.Align(s.Center), s.Gap(8),
			s.Width(s.Fit), s.MaxWidth(380),
			s.Padding(8, 8, 8, 12), s.Radius(12),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.Shadow(s.BoxShadow{Y: 8, Blur: 28, Color: shadowColor(app)}),
		).Children(func() {
			if t.Type == "error" {
				ui.Box().Style(
					s.Width(6), s.Height(6), s.Radius(999), s.Shrink(0),
					s.Background(func() s.Color { return app.Palette.Get().Error }),
				)
			}
			ui.Text(t.Title).Style(
				s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium), s.LineHeight(1.5), s.Grow(1), s.MinWidth(0),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			if t.Action != "" {
				t.ActionButton().Style(
					s.Height(24), s.Padding(0, 10), s.Radius(8), s.Shrink(0),
					s.BorderWidth(0), s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium), s.Cursor(s.CursorPointer),
					s.Background(func() s.Color { return app.Palette.Get().Inset }),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					s.Hover(s.Background(s.Palette.SurfaceHover)),
				).Children(func() {
					ui.Text(t.Action)
				})
			}
			t.CloseButton().
				Label(func() string { return i18n.T("composer.dismissToast") }).
				Style(
					s.Width(20), s.Height(20), s.Radius(999), s.Padding(0), s.Shrink(0),
					s.Align(s.Center), s.Justify(s.Center), s.BorderWidth(0),
					s.Background(s.Transparent), s.Cursor(s.CursorPointer),
					s.Hover(s.Background(s.Palette.SurfaceHover)),
				).Children(func() {
				icons.Icon("close").Style(
					s.Width(14), s.Height(14),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
		})
	})
}
