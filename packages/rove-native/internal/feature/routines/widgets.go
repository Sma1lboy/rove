package routines

import (
	"strings"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"

	s "github.com/egoist/mygo/style"
)

func metaRow(app *state.App, label string, value func()) {
	width := float32(60)
	if localeEn() {
		width = 76
	}
	ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Start)).Children(func() {
		ui.Text(label).Style(
			s.FontSize(kit.Type(app).Meta), s.Width(width), s.NoShrink(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Column().Style(s.Grow(1), s.MinWidth(0)).Children(value)
	})
}

func sectionTitle(app *state.App, text string) {
	ui.Text(text).Style(
		s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Semibold), s.Padding(8, 0, 2, 0),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func routineDots(app *state.App, look string) {
	ui.Box().Style(
		s.Width(11), s.Height(11), s.NoShrink(true),
	).Draw(func(p *ui.Painter, r ui.Rect) {
		pal := app.Palette.Get()
		color := pal.Muted
		switch look {
		case "error":
			color = pal.Error
		case "waiting":
			color = pal.Warning
		case "done":
			color = pal.Success
		}
		var lv [9]float32
		for i := range lv {
			lv[i] = 0.12
		}
		switch look {
		case "error":
			for _, i := range []int{0, 4, 8, 2, 6} {
				lv[i] = 1
			}
		case "waiting":
			for i := range lv {
				lv[i] = 1
			}
		case "done":
			for i := range lv {
				lv[i] = 0.4
			}
			for _, i := range []int{3, 7, 5, 2} {
				lv[i] = 1
			}
		default:
			for _, i := range []int{1, 2, 5, 8, 7, 6, 3, 0} {
				lv[i] = 0.6
			}
		}
		ox := r.X + (r.W-11)/2
		oy := r.Y + (r.H-11)/2
		for i, level := range lv {
			if level <= 0 {
				continue
			}
			col, row := float32(i%3), float32(i/3)
			p.Fill(ui.Rect{X: ox + col*4, Y: oy + row*4, W: 3, H: 3}, color.Alpha(level), 1.5)
		}
	})
}

func errorLine(app *state.App, msg string) {
	ui.Text(msg).Role(ui.RoleAlert).Style(
		s.FontSize(kit.Type(app).Meta), s.Wrap(true),
		s.TextColor(func() s.Color {
			p := app.Palette.Get()
			return p.Error.Mix(p.Ink, 0.15)
		}),
	)
}

func emptyNote(app *state.App, text string) {
	ui.Text(text).Style(
		s.FontSize(kit.Type(app).Body), s.Wrap(true), s.Padding(6, 0),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func inlineCodeLine(app *state.App, text string) {
	parts := strings.Split(text, "`")
	ui.Row().Style(s.Width(s.Fill), s.Gap(0), s.Wrap(true), s.Align(s.Center)).Children(func() {
		for i, part := range parts {
			if part == "" {
				continue
			}
			if i%2 == 1 {
				ui.Text(part).Style(
					s.FontSize(kit.Type(app).Meta), s.Font(theme.MonoFont), s.SingleLine(true),
					s.Padding(1, 4), s.Radius(4),
					s.Background(func() s.Color { return app.Palette.Get().Inset }),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			} else {
				ui.Text(part).Style(
					s.FontSize(kit.Type(app).Meta), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			}
		}
	})
}
