package settings

import (
	"slices"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type capsSpec struct {
	id      string
	name    func() string
	direct  []string
	prefix  []string
	changed bool
}

func (k *keysState) prefixName() string {
	if key := k.data.Get().Prefix.keyText(); key != "" {
		return key
	}
	return tr("settings.keys.prefixDisabled")()
}

func spelled(direct, prefix []string, prefixName string) []string {
	out := append([]string{}, direct...)
	for _, stroke := range prefix {
		out = append(out, prefixName+" "+stroke)
	}
	return out
}

func joinCaps(strokes []string) string {
	var lines []string
	for chunk := range slices.Chunk(strokes, 4) {
		lines = append(lines, strings.Join(chunk, " / "))
	}
	return strings.Join(lines, " /\n")
}

func bindingCaps(app *state.App, k *keysState, spec capsSpec) {
	label := func() string { return tf("settings.keys.recordFor", "name", spec.name()) }
	record := func() { k.record(spec.id) }
	ui.DynamicOn(func() bool { return k.rec.Get().id == spec.id }, func(active bool) {
		ui.Row().Style(s.Gap(6), s.Align(s.Center)).Children(func() {
			if active {
				cap := keycap(app, "keys-record:"+spec.id, "active", label, func() string { return k.prompt(k.prefixName()) }, record)
				cap.AutoFocus().OnKey(func(ev ui.KeyEvent) bool {
					if ev.Key != ui.KeyUnknown {
						k.stroke(ev)
					}
					return true
				}).OnFocus(func(in bool) {
					if !in {
						k.cancelRecord(spec.id)
					}
				})
				return
			}
			if len(spec.direct) == 0 && len(spec.prefix) == 0 {
				keycap(app, "keys-record:"+spec.id, "empty", label, tr("settings.keys.unbound"), record)
				return
			}
			tone := "idle"
			if spec.changed {
				tone = "changed"
			}
			one := func(mode string, text func() string) {
				removable(app, k, spec, mode, func() {
					keycap(app, "keys-record:"+spec.id+":"+mode, tone, label, text, record)
				})
			}
			if len(spec.direct) > 0 {
				one("direct", func() string { return joinCaps(spec.direct) })
			}
			if len(spec.prefix) > 0 {
				one("prefix", func() string { return joinCaps(spelled(nil, spec.prefix, k.prefixName())) })
			}
		})
	})
}

func removable(app *state.App, k *keysState, spec capsSpec, mode string, cap func()) {
	hovered := ui.NewSignal(false)
	ui.Row().Style(s.Position(s.Relative)).OnHover(hovered.Set).Children(func() {
		cap()
		shown := func() bool { return hovered.Get() || k.notice.Get().id == spec.id }
		label := func() string { return tf("settings.keys.removeFor", "name", spec.name()) }
		ui.Box().Style(
			s.Position(s.Absolute), s.Top(-8), s.Right(-8), s.Width(16), s.Height(16), s.Radius(5),
			s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color { return app.Palette.Get().Menu }),
			s.Opacity(func() float32 {
				if shown() {
					return 1
				}
				return 0
			}),
		).OnClick(func() { k.set(spec.id, map[string]any{mode: []string{}}) }).
			Key("keys-clear:" + spec.id + ":" + mode).Role(ui.RoleButton).Label(label).Children(func() {
			navIcon("close").Style(s.Width(10), s.Height(10), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
		})
	})
}

func keycap(app *state.App, key, tone string, label, text func() string, onClick func()) ui.Element {
	el := ui.Row().Style(
		s.MinHeight(28), s.Padding(4, 12), s.Radius(6), s.Align(s.Center), s.NoShrink(true),
		s.Cursor(s.CursorPointer), s.BorderWidth(1),
		s.BorderColor(func() s.Color {
			if tone == "active" {
				return app.Palette.Get().Accent
			}
			return app.Palette.Get().Line
		}),
		s.Background(func() s.Color {
			if tone == "active" {
				return app.Palette.Get().Inset
			}
			return app.Palette.Get().Surface
		}),
		s.Hover(s.Background(s.Palette.SurfaceHover)),
	).OnClick(onClick).Key(key).Role(ui.RoleButton).Label(label)
	el.Children(func() {
		ui.Text(text).Style(
			s.Font(theme.MonoFont), s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				switch tone {
				case "active", "changed":
					return p.Accent
				case "empty":
					return p.Subtle
				}
				return p.Ink
			}),
		)
	})
	return el
}

func bindingNote(app *state.App, k *keysState, id string, defaults func() string) {
	sz := kit.Type(app)
	ui.Show(func() bool { return k.notice.Get().id == id && k.notice.Get().text != "" }, func() {
		ui.Text(func() string { return k.notice.Get().text }).Style(
			s.FontSize(sz.Meta), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
		)
	}, func() {
		if defaults == nil {
			return
		}
		ui.Row().Style(s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
			ui.Text(func() string { return tf("settings.keys.defaultKeys", "keys", defaults()) }).Style(
				s.FontSize(sz.Meta),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			kit.Link(app, "keys-reset:"+id, tr("settings.keys.reset"), func() { k.saveReset(id) })
		})
	})
}
