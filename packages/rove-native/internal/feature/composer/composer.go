package composer

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func typeScale(app *state.App) theme.TypeScale {
	return theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
}

// Hooks is what the composer shows but does not own. Context is the reading
// behind the context ring: a tracked percent and the popover's content.
type Hooks struct {
	Context func(app *state.App, r *feature.Registry, tabID func() string) (percent func() (float64, bool), body func(close func()))
}

func Register(r *feature.Registry, hooks Hooks) {
	r.AddComposerArea(feature.ComposerArea{ID: "composer.queue", View: queueArea})
	r.AddComposerArea(feature.ComposerArea{ID: "composer.attachments", View: attachmentsArea})
	r.AddComposerControl(feature.ComposerControl{ID: "composer.attach", View: attachButton})
	r.AddComposerControl(feature.ComposerControl{ID: "composer.mode", View: modeChip})
	r.AddComposerControl(feature.ComposerControl{ID: "composer.engine", View: engineChip, End: true})
	r.AddComposerControl(feature.ComposerControl{ID: "composer.context", End: true, View: func(app *state.App, h feature.ComposerHandle) {
		contextChip(app, r, h, hooks)
	}})
	r.AddComposerControl(feature.ComposerControl{ID: "composer.voice", View: voiceButton, End: true})
	r.AddComposerControl(feature.ComposerControl{ID: "composer.send", View: sendControls, End: true})
	r.AddComposerPopup(feature.ComposerPopup{ID: "composer.picker", View: pickerView})
	r.AddComposerDrop(feature.ComposerDrop{ID: "composer.drop", Handle: dropHook})
	r.AddComposerKeyHook(feature.ComposerKeyHook{ID: "composer.picker", Handle: pickerHook})
	r.AddComposerKeyHook(feature.ComposerKeyHook{ID: "composer.paste", Handle: pasteHook})
	r.AddComposerKeyHook(feature.ComposerKeyHook{ID: "composer.menu", Handle: menuHook})
	r.AddComposerKeyHook(feature.ComposerKeyHook{ID: "composer.send", Handle: sendHook})
}

func boxButton(el ui.Element, fn func()) ui.Element {
	return el.Focusable().Role(ui.RoleButton).OnClick(fn).OnKey(func(ev ui.KeyEvent) bool {
		if ev.Mods == 0 && (ev.Key == ui.KeyEnter || ev.Key == ui.KeySpace) {
			fn()
			return true
		}
		return false
	})
}

func chipStyle(app *state.App, active func() bool) s.Attr {
	return s.Of(
		s.Height(32), s.Padding(0, 12), s.Radius(8), s.Gap(4), s.Align(s.Center),
		s.BorderWidth(0), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if active() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
		s.TextColor(func() s.Color {
			if active() {
				return app.Palette.Get().Ink
			}
			return app.Palette.Get().Muted
		}),
		s.Hover(s.Background(s.Palette.SurfaceHover)),
		s.Disabled(s.Opacity(0.5)),
	)
}

func iconToolStyle(app *state.App) s.Attr {
	return s.Of(
		s.Width(32), s.Height(32), s.Radius(999), s.Padding(0), s.Align(s.Center), s.Justify(s.Center),
		s.BorderWidth(0), s.Background(s.Transparent), s.Cursor(s.CursorPointer),
		s.Hover(s.Background(s.Palette.SurfaceHover)),
	)
}

func shadowColor(app *state.App) s.Color {
	p := app.Palette.Peek()
	if p.Dark {
		return s.RGBA(0, 0, 0, 0.45)
	}
	return s.RGBA(0, 0, 0, 0.14)
}
