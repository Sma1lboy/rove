package settings

import (
	"context"
	"errors"
	"math"
	"regexp"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

const controlHeight = 32

func inputStyle(app *state.App) s.Attr {
	sz := typeScale(app)
	return s.Of(
		s.Height(controlHeight), s.Padding(0, 10), s.Radius(8), s.MinWidth(80),
		s.FontSize(sz.Meta),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
		s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Hover(s.BorderColor(s.Palette.BorderStrong)),
		s.Focused(s.BorderColor(s.Palette.Focus)),
	)
}

func selectStyle(app *state.App) s.Attr {
	sz := typeScale(app)
	return s.Of(
		s.Height(controlHeight), s.Padding(0, 10), s.Radius(8), s.FontSize(sz.Meta), s.MinWidth(120), s.Gap(8),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Hover(s.Background(s.Palette.SurfaceHover)),
	)
}

func fitsJoined(labels []string) bool {
	width := 0
	for _, l := range labels {
		for _, r := range l {
			width++
			if r >= 0x2e80 {
				width++
			}
		}
	}
	return len(labels) <= 4 && width <= 36
}

func segmented(app *state.App, key string, options []string, labelOf func(string) string, selected func() string, pick func(string)) {
	ui.Row().Style(
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
		s.Radius(12), s.Padding(3), s.Gap(2), s.Align(s.Center), s.NoShrink(true),
	).Children(func() {
		for _, choice := range options {
			value := choice
			hovered := ui.NewSignal(false)
			active := func() bool { return selected() == value }
			ui.Row().Style(
				s.MinHeight(24), s.Padding(0, 12), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
				s.Cursor(s.CursorPointer),
				s.Background(func() s.Color {
					if active() {
						return app.Palette.Get().Menu
					}
					return s.Transparent
				}),
				s.BorderWidth(1),
				s.BorderColor(func() s.Color {
					if active() {
						return app.Palette.Get().LineFaint
					}
					return s.Transparent
				}),
			).OnHover(hovered.Set).OnClick(func() { pick(value) }).
				Key(key + ":" + value).Role(ui.RoleButton).Label(func() string { return labelOf(value) }).Children(func() {
				ui.Text(func() string { return labelOf(value) }).Style(
					s.FontSize(typeScale(app).Meta), s.FontWeight(s.Medium), s.SingleLine(true),
					s.TextColor(func() s.Color {
						p := app.Palette.Get()
						if active() || hovered.Get() {
							return p.Ink
						}
						return p.Subtle
					}),
				)
			})
		}
	})
}

func (m *model) selectRow(app *state.App, id, labelKey, hintKey, prefKey, fallback string, options func() []string, labelOf func(string) string, parse func(string) any) {
	get := func() string { return m.current().scalarStr(prefKey, fallback) }
	sel := ui.NewSignal(m.peek().scalarStr(prefKey, fallback))
	ui.Watch(sel.Get, func(v, _ string) {
		if get() != v {
			var val any = v
			if parse != nil {
				val = parse(v)
			}
			m.setPref(prefKey, val)
		}
	})
	ui.Watch(get, func(v, _ string) {
		if sel.Peek() != v {
			sel.Set(v)
		}
	})
	if options == nil {
		options = func() []string { return m.current().optionList(prefKey) }
	}
	if labelOf == nil {
		labelOf = func(v string) string { return v }
	}
	settingRow(app, id, tr(labelKey), hintOrNil(hintKey), func() {
		ui.Dynamic(func() {
			choices := options()
			labels := make([]string, len(choices))
			for i, c := range choices {
				labels[i] = labelOf(c)
			}
			if fitsJoined(labels) {
				segmented(app, "setting-choice:"+id, choices, labelOf, sel.Get, sel.Set)
				return
			}
			ui.SelectNamed(sel, options, labelOf).Key("setting-select:" + id).Label(tr(labelKey)).Style(selectStyle(app))
		})
	})
}

func (m *model) selectChoicesRow(app *state.App, id, labelKey, hintKey, prefKey, fallback string, choices []string, labelOf func(string) string, parse func(string) any) {
	m.selectRow(app, id, labelKey, hintKey, prefKey, fallback, func() []string { return choices }, labelOf, parse)
}

func (m *model) numberRow(app *state.App, id, labelKey, hintKey, prefKey string, fallback int, defLo, defHi, step float64, below ...func()) {
	get := func() float64 { return float64(m.current().intv(prefKey, fallback)) }
	lo, hi := m.peek().optionRange(prefKey, defLo, defHi)
	sig := ui.NewSignal(float64(m.peek().intv(prefKey, fallback)))
	ui.Watch(sig.Get, func(v, _ float64) {
		want := int(math.Round(v))
		if want != m.current().intv(prefKey, fallback) {
			m.setPref(prefKey, want)
		}
	})
	ui.Watch(get, func(v, _ float64) {
		if math.Abs(sig.Peek()-v) > 0.001 {
			sig.Set(v)
		}
	})
	var extra func()
	if len(below) > 0 {
		extra = below[0]
	}
	settingRowBelow(app, id, tr(labelKey), hintOrNil(hintKey), extra, func() {
		ni := ui.NumberInput(sig, lo, hi, step)
		ni.Key("setting-number:"+id).Label(tr(labelKey)).Style(
			s.Width(112), s.Height(controlHeight), s.Radius(8), s.Gap(2), s.Padding(0, 4, 0, 0), s.Align(s.Center),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		ni.Input().Key("setting-input:"+id).Style(
			s.Grow(1), s.MinWidth(0), s.Width(0), s.Height(28), s.Padding(0, 8), s.BorderWidth(0),
			s.Background(s.Transparent), s.FontSize(typeScale(app).Meta),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		knob := s.Of(
			s.Width(24), s.Height(24), s.Padding(0), s.Radius(12), s.BorderWidth(0),
			s.Background(func() s.Color { return app.Palette.Get().Menu }),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			s.Disabled(s.Opacity(0.4)),
		)
		ni.Decrease().Key("setting-dec:" + id).Style(knob)
		ni.Increase().Key("setting-inc:" + id).Style(knob)
	})
}

type textOpts struct {
	placeholder func() string
	clearKey    string
	suggest     func() []string
	below       func()
}

var fontLengthRe = regexp.MustCompile(`at most \d+ characters`)

func commitError(prefKey, labelKey string, err error) string {
	var api *bridge.APIError
	if !errors.As(err, &api) || api.Code != "BAD_ARGS" {
		return errorText(err)
	}
	setting := i18n.Peek(labelKey)
	switch prefKey {
	case "worktreeCustom":
		return tfp("settings.general.worktreeCustomInvalid", "setting", setting)
	case "shell":
		return tfp("settings.general.shellInvalid", "setting", setting)
	case "monoFont", "uiFont":
		key := "settings.appearance.fontInvalid"
		switch {
		case fontLengthRe.MatchString(api.Message):
			key = "settings.appearance.fontTooLong"
		case strings.Contains(api.Message, "control characters"):
			key = "settings.appearance.fontBadChars"
		}
		example := "JetBrains Mono"
		if prefKey == "uiFont" {
			example = "Inter"
		}
		return tfp(key, "setting", setting, "example", example)
	}
	return errorText(err)
}

func (m *model) textRow(app *state.App, id, labelKey, hintKey, prefKey string, placeholder func() string, _ bool) {
	m.textRowWith(app, id, labelKey, hintKey, prefKey, textOpts{placeholder: placeholder})
}

func (m *model) textRowWith(app *state.App, id, labelKey, hintKey, prefKey string, o textOpts) {
	saved := func() string { return m.current().str(prefKey, "") }
	draft := ui.NewSignal(m.peek().str(prefKey, ""))
	last := m.peek().str(prefKey, "")
	ui.Watch(saved, func(v, _ string) {
		if draft.Peek() == last {
			draft.Set(v)
		}
		last = v
	})
	send := func(next string) {
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			err := m.app.Client.Request(ctx, "prefs.set", map[string]any{"key": prefKey, "value": next}, nil)
			m.app.Post(func() {
				if err != nil {
					m.toast(commitError(prefKey, labelKey, err))
					return
				}
				last = next
				go m.reload()
			})
		}()
	}
	commit := func() {
		next := strings.TrimSpace(draft.Peek())
		if next != m.peek().str(prefKey, "") {
			send(next)
		}
	}
	revert := func() { draft.Set(m.peek().str(prefKey, "")) }
	settingRowBelow(app, id, tr(labelKey), hintOrNil(hintKey), o.below, func() {
		ui.Row().Style(
			s.Width(224), s.Height(controlHeight), s.Radius(8), s.Align(s.Center), s.Padding(0, 4, 0, 0),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		).Children(func() {
			input := ui.TextInput(draft)
			if o.placeholder != nil {
				input.Placeholder(o.placeholder)
			}
			input.OnSubmit(commit)
			input.OnKey(func(k ui.KeyEvent) bool {
				if k.Key == ui.KeyEscape && k.Mods == 0 && draft.Peek() != m.peek().str(prefKey, "") {
					revert()
					return true
				}
				return false
			})
			input.Key("setting-input:"+id).Label(tr(labelKey)).Style(
				s.Grow(1), s.MinWidth(0), s.Width(0), s.Height(28), s.Padding(0, 10), s.BorderWidth(0),
				s.Background(s.Transparent), s.FontSize(typeScale(app).Meta),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
			input.OnFocus(func(in bool) {
				if !in {
					commit()
				}
			})
			if o.clearKey != "" {
				ui.Show(func() bool { return draft.Get() != "" }, func() {
					smallIconButton(app, "setting-clear:"+id, "close", tr(o.clearKey), func() {
						draft.Set("")
						commit()
					})
				}, func() {})
			}
			if o.suggest != nil {
				ui.Box().Style(
					s.Width(24), s.Height(24), s.Radius(6), s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
				).PopoverMenuButton(func(menu *ui.Menu) {
					for _, v := range o.suggest() {
						value := v
						menu.Item(value).OnClick(func() {
							draft.Set(value)
							commit()
						})
					}
				}, ui.PopoverMenuButtonOptions{Placement: ui.Placement{Align: s.End}}).
					Key("setting-suggest:" + id).Role(ui.RoleButton).Label(tr(labelKey)).Children(func() {
					icons.Icon("chevron-down").Style(
						s.Width(14), s.Height(14),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
			}
		})
	})
}
