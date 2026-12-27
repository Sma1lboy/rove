package kit

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

// EngineMark is an engine's icon in a size x size box, or its initial when it
// ships none. A nameless engine leaves the box empty.
func EngineMark(app *state.App, icon icons.EngineIcon, name, id string, size float32) ui.Element {
	box := []s.Attr{s.Width(size), s.Height(size), s.NoShrink(true)}
	if icon.Img != nil {
		src := icon.Img
		return ui.Image(func() ui.ImageSource { return src }).Fit(ui.Contain).Style(box...)
	}
	if icon.SVG != nil {
		return ui.Image(icon.SVG).Fit(ui.Contain).Style(append(box, s.TextColor(func() s.Color { return app.Palette.Get().Ink }))...)
	}
	seed := strings.TrimSpace(name)
	if seed == "" {
		seed = strings.TrimSpace(id)
	}
	letter := ""
	for _, r := range seed {
		letter = strings.ToUpper(string(r))
		break
	}
	sz := Type(app)
	return ui.Box().Style(append(box, s.Align(s.Center), s.Justify(s.Center))...).Children(func() {
		if letter == "" {
			return
		}
		ui.Box().Style(
			s.Width(size-1), s.Height(size-1), s.Radius(4),
			s.BorderWidth(1.5), s.BorderColor(func() s.Color { return app.Palette.Get().Accent }),
			s.Align(s.Center), s.Justify(s.Center),
		).Children(func() {
			ui.Text(letter).Style(
				s.Font(theme.MonoFont), s.FontSize(func() float32 { return min(sz.Mono(), size*0.6) }), s.FontWeight(s.Bold), s.LineHeight(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
	})
}
