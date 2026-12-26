package settings

import (
	"math"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

func bindBool(m *model, prefKey string, fallback bool) *ui.Signal[bool] {
	sig := ui.NewSignal(m.current().boolv(prefKey, fallback))
	ui.Watch(sig.Get, func(v, _ bool) {
		if m.current().boolv(prefKey, fallback) != v {
			m.setPref(prefKey, v)
		}
	})
	ui.Watch(func() bool { return m.current().boolv(prefKey, fallback) }, func(v, _ bool) {
		if sig.Peek() != v {
			sig.Set(v)
		}
	})
	return sig
}

func hintOrNil(hintKey string) func() string {
	if hintKey == "" {
		return nil
	}
	return tr(hintKey)
}

func settingRow(app *state.App, id string, label func() string, hint func() string, control func()) {
	ui.Row().Style(
		s.Width(s.Fill), s.MinHeight(52), s.Padding(10, 14), s.Gap(16),
		s.Align(s.Center), s.Wrap(true), s.Justify(s.SpaceBetween),
	).Key("setting:" + id).Children(func() {
		ui.Column().Style(s.Grow(1), s.MinWidth(140), s.Gap(2)).Children(func() {
			ui.Text(label).Style(
				s.FontSize(13), s.FontWeight(s.Medium),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			if hint != nil {
				ui.Show(func() bool { return hint() != "" }, func() {
					ui.Text(hint).Style(
						s.FontSize(11.5), s.LineHeight(1.35), s.Wrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}, func() {})
			}
		})
		if control != nil {
			ui.Row().Style(s.Align(s.Center), s.Gap(6), s.Shrink(0), s.Justify(s.End)).Children(control)
		}
	})
}

func settingGroup(app *state.App, titleKey string, rows ...func()) {
	ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
		if titleKey != "" {
			ui.Text(tr(titleKey)).Style(
				s.FontSize(12), s.FontWeight(s.Medium), s.PaddingLeft(14), s.PaddingBottom(2),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}
		ui.Column().Style(
			s.Width(s.Fill), s.Radius(10), s.Overflow(s.Clip),
			s.Background(func() s.Color { return app.Palette.Get().Surface }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		).Children(func() {
			for i, build := range rows {
				if i > 0 {
					ui.Row().Style(s.Width(s.Fill), s.Padding(0, 14)).Children(func() {
						ui.Box().Style(
							s.Width(s.Fill), s.Height(1),
							s.Background(func() s.Color { return app.Palette.Get().LineFaint }),
						)
					})
				}
				build()
			}
		})
	})
}

func settingButton(app *state.App, key string, label func() string, primary bool, disabled func() bool, onClick func()) ui.Element {
	el := ui.Button(label).Key(key).Label(label).OnClick(onClick)
	if disabled != nil {
		el.Disabled(disabled)
	}
	if primary {
		el.Style(
			s.Height(28), s.Padding(0, 10), s.Radius(6), s.FontSize(12), s.FontWeight(s.Medium),
			s.BorderWidth(0), s.NoShrink(true),
			s.Background(func() s.Color { return app.Palette.Get().Accent }),
			s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
			s.Hover(s.Background(s.Palette.AccentHover)),
			s.Disabled(s.Opacity(0.45)),
		)
	} else {
		el.Style(
			s.Height(28), s.Padding(0, 10), s.Radius(6), s.FontSize(12), s.FontWeight(s.Medium),
			s.BorderWidth(1), s.NoShrink(true),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Hover(s.Background(s.Palette.SurfaceHover)),
			s.Disabled(s.Opacity(0.45)),
		)
	}
	return el
}

func dangerButton(app *state.App, key string, label func() string, disabled func() bool, onClick func()) ui.Element {
	el := ui.Button(label).Key(key).Label(label).OnClick(onClick)
	if disabled != nil {
		el.Disabled(disabled)
	}
	el.Style(
		s.Height(28), s.Padding(0, 10), s.Radius(6), s.FontSize(12), s.FontWeight(s.Medium),
		s.BorderWidth(1), s.NoShrink(true),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.TextColor(func() s.Color { return app.Palette.Get().Error }),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Hover(s.Background(s.Palette.SurfaceHover)),
		s.Disabled(s.Opacity(0.45)),
	)
	return el
}

func smallIconButton(app *state.App, key string, iconName string, label func() string, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Width(24), s.Height(24), s.Radius(6),
		s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).OnClick(onClick).Key(key).Role(ui.RoleButton).Label(label).Tooltip(label).Children(func() {
		icons.Icon(iconName).Style(
			s.Width(14), s.Height(14),
			s.TextColor(func() s.Color {
				if hovered.Get() {
					return app.Palette.Get().Ink
				}
				return app.Palette.Get().Muted
			}),
		)
	})
}

func inputStyle(app *state.App) s.Attr {
	return s.Of(
		s.Height(28), s.Padding(0, 10), s.Radius(6), s.MinWidth(80),
		s.FontSize(12),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		s.PlaceholderColor(func() s.Color { return app.Palette.Get().Muted }),
		s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Hover(s.BorderColor(s.Palette.BorderStrong)),
		s.Focused(s.BorderColor(s.Palette.Focus)),
	)
}

func selectStyle(app *state.App) s.Attr {
	return s.Of(
		s.Height(28), s.Padding(0, 10), s.Radius(6), s.FontSize(12), s.MinWidth(120),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Hover(s.Background(s.Palette.SurfaceHover)),
	)
}

func (m *model) toggleRow(app *state.App, id, labelKey, hintKey, prefKey string, fallback bool) {
	sig := bindBool(m, prefKey, fallback)
	settingRow(app, id, tr(labelKey), hintOrNil(hintKey), func() {
		ui.Switch(sig, "").Key("setting-toggle:" + id).Label(tr(labelKey))
	})
}

func (m *model) selectRow(app *state.App, id, labelKey, hintKey, prefKey, fallback string, options func() []string, labelOf func(string) string, parse func(string) any) {
	get := func() string { return m.current().scalarStr(prefKey, fallback) }
	sel := ui.NewSignal(get())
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
		ui.SelectNamed(sel, options, labelOf).Key("setting-select:" + id).Label(tr(labelKey)).Style(selectStyle(app))
	})
}

func (m *model) selectChoicesRow(app *state.App, id, labelKey, hintKey, prefKey, fallback string, choices []string, labelOf func(string) string, parse func(string) any) {
	m.selectRow(app, id, labelKey, hintKey, prefKey, fallback, func() []string { return choices }, labelOf, parse)
}

func (m *model) numberRow(app *state.App, id, labelKey, hintKey, prefKey string, fallback int, defLo, defHi, step float64) {
	get := func() float64 { return float64(m.current().intv(prefKey, fallback)) }
	lo, hi := m.current().optionRange(prefKey, defLo, defHi)
	sig := ui.NewSignal(get())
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
	settingRow(app, id, tr(labelKey), hintOrNil(hintKey), func() {
		ni := ui.NumberInput(sig, lo, hi, step)
		ni.Key("setting-number:" + id).Label(tr(labelKey)).Style(s.Gap(2))
		ni.Input().Key("setting-input:" + id).Style(s.Of(inputStyle(app), s.Width(72), s.Padding(0, 8)))
		btn := s.Of(
			s.Width(24), s.Height(28), s.Padding(0), s.Radius(6),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			s.BorderWidth(1),
			s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		ni.Decrease().Key("setting-dec:" + id).Style(btn)
		ni.Increase().Key("setting-inc:" + id).Style(btn)
	})
}

func (m *model) textRow(app *state.App, id, labelKey, hintKey, prefKey string, placeholder func() string, reset bool) {
	draft := ui.NewSignal(m.current().str(prefKey, ""))
	commit := func() {
		next := strings.TrimSpace(draft.Peek())
		if next == m.current().str(prefKey, "") {
			return
		}
		m.setPrefDone(prefKey, next, func(ok bool) {
			if ok {
				draft.Set(m.current().str(prefKey, ""))
			}
		})
	}
	settingRow(app, id, tr(labelKey), hintOrNil(hintKey), func() {
		input := ui.TextInput(draft)
		if placeholder != nil {
			input.Placeholder(placeholder)
		}
		input.OnSubmit(commit)
		input.Key("setting-input:" + id).Label(tr(labelKey)).Style(s.Of(inputStyle(app), s.Width(200)))
		input.OnFocus(func(in bool) {
			if !in {
				commit()
			}
		})
		if reset {
			settingButton(app, "setting-reset:"+id, tr("settings.general.clearField"), false,
				func() bool { return m.current().str(prefKey, "") == "" },
				func() {
					draft.Set("")
					commit()
				})
		}
	})
}

func settingStackRow(app *state.App, id string, label func() string, hint func() string, body func()) {
	ui.Column().Style(s.Width(s.Fill), s.Padding(12, 14), s.Gap(10)).Key("setting:" + id).Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
			ui.Text(label).Style(
				s.FontSize(13), s.FontWeight(s.Medium),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			if hint != nil {
				ui.Show(func() bool { return hint() != "" }, func() {
					ui.Text(hint).Style(
						s.FontSize(11.5), s.LineHeight(1.35), s.Wrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}, func() {})
			}
		})
		body()
	})
}

func (m *model) enumToggleRow(app *state.App, id, labelKey, hintKey, prefKey, onValue, offValue, fallback string) {
	get := func() bool { return m.current().scalarStr(prefKey, fallback) == onValue }
	sig := ui.NewSignal(get())
	ui.Watch(sig.Get, func(v, _ bool) {
		if v != get() {
			if v {
				m.setPref(prefKey, onValue)
			} else {
				m.setPref(prefKey, offValue)
			}
		}
	})
	ui.Watch(get, func(v, _ bool) {
		if sig.Peek() != v {
			sig.Set(v)
		}
	})
	settingRow(app, id, tr(labelKey), hintOrNil(hintKey), func() {
		ui.Switch(sig, "").Key("setting-toggle:" + id).Label(tr(labelKey))
	})
}

func readOnlyRow(app *state.App, id string, label, hint, value func() string) {
	var control func()
	if value != nil {
		control = func() {
			ui.Text(value).Style(
				s.FontSize(12), s.MaxWidth(320), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
	}
	settingRow(app, id, label, hint, control)
}

func confirmDialog(app *state.App, key string, open *ui.Signal[bool], title, body, action func() string, danger bool, onConfirm func()) {
	ui.Dialog(open, func(panel ui.Element) {
		panel.Style(
			s.Width(420), s.MaxWidth(s.Percent(100)), s.Padding(20), s.Gap(14), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		ui.Text(func() string { return title() }).Style(
			s.FontSize(15), s.FontWeight(s.Semibold), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Text(func() string { return body() }).Style(
			s.FontSize(13), s.Wrap(true), s.LineHeight(1.4),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.End), s.Gap(8), s.Align(s.Center)).Children(func() {
			settingButton(app, key+":cancel", tr("settings.cancel"), false, nil, func() { open.Set(false) })
			if danger {
				dangerButton(app, key+":confirm", action, nil, func() {
					open.Set(false)
					onConfirm()
				})
			} else {
				settingButton(app, key+":confirm", action, true, nil, func() {
					open.Set(false)
					onConfirm()
				})
			}
		})
	})
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if strings.TrimSpace(v) != "" {
			return v
		}
	}
	return ""
}

func labelOfT(prefix string) func(string) string {
	return func(v string) string { return i18n.T(prefix + v) }
}
