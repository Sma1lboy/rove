package settings

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func codeText(app *state.App, text func() string) ui.Element {
	return ui.Spans(func() []ui.Span {
		parts := strings.Split(text(), "`")
		if len(parts)%2 == 0 {
			return []ui.Span{{Text: strings.Join(parts, "`")}}
		}
		code := s.Of(
			s.Font(theme.MonoFont), s.Radius(4), s.Padding(1, 4),
			s.Background(app.Palette.Get().Ink.Alpha(0.06)),
		)
		spans := make([]ui.Span, 0, len(parts))
		for i, part := range parts {
			if part == "" {
				continue
			}
			span := ui.Span{Text: part}
			if i%2 == 1 {
				span.Style = code
			}
			spans = append(spans, span)
		}
		return spans
	})
}
