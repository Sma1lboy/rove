package settings

import (
	"math"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func bindBool(m *model, prefKey string, fallback bool) *ui.Signal[bool] {
	sig := ui.NewSignal(m.peek().boolv(prefKey, fallback))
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

func settingRow(app *state.App, id string, label func() string, hint func() string, control func()) ui.Element {
	sz := typeScale(app)
	row := ui.Row().Style(
		s.Width(s.Fill), s.MinHeight(52), s.Padding(10, 14), s.Gap(16),
		s.Align(s.Center), s.Justify(s.SpaceBetween),
		s.Background(func() s.Color {
			if m := modelOf(app); m != nil && m.highlight.Get() == id {
				return app.Palette.Get().AccentSoft
			}
			return s.Transparent
		}),
	).Key("setting:" + id).Children(func() {
		ui.Column().Style(s.Grow(1), s.MinWidth(140), s.Gap(2)).Children(func() {
			ui.Text(label).Style(
				s.FontSize(sz.Body), s.FontWeight(s.Medium),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			if hint != nil {
				ui.Show(func() bool { return hint() != "" }, func() {
					codeText(app, hint).Style(
						s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}, func() {})
			}
		})
		if control != nil {
			ui.Row().Style(s.Align(s.Center), s.Gap(6), s.Shrink(0), s.Justify(s.End)).Children(control)
		}
	})
	registerRowRef(app, id, &row)
	return row
}

func settingGroup(app *state.App, titleKey string, rows ...func()) ui.Element {
	return settingGroupFoot(app, titleKey, nil, rows...)
}

func settingGroupFoot(app *state.App, titleKey string, foot func() string, rows ...func()) ui.Element {
	sz := typeScale(app)
	return ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
		if titleKey != "" {
			ui.Text(tr(titleKey)).Style(
				s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.PaddingLeft(14), s.PaddingBottom(2),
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
					rowDivider(app)
				}
				build()
			}
		})
		if foot != nil {
			ui.Show(func() bool { return foot() != "" }, func() {
				codeText(app, foot).Style(
					s.FontSize(sz.Meta), s.Padding(0, 14), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			}, func() {})
		}
	})
}

func settingGroupTitle(app *state.App, title func() string, rows ...func()) {
	sz := typeScale(app)
	ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
		ui.Text(title).Style(
			s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.PaddingLeft(14), s.PaddingBottom(2),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		ui.Column().Style(
			s.Width(s.Fill), s.Radius(10), s.Overflow(s.Clip),
			s.Background(func() s.Color { return app.Palette.Get().Surface }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		).Children(func() {
			for i, build := range rows {
				if i > 0 {
					rowDivider(app)
				}
				build()
			}
		})
	})
}

func rowDivider(app *state.App) {
	ui.Row().Style(s.Width(s.Fill), s.Padding(0, 14)).Children(func() {
		ui.Box().Style(
			s.Width(s.Fill), s.Height(1),
			s.Background(func() s.Color { return app.Palette.Get().LineFaint }),
		)
	})
}

func withDivider(app *state.App, isFirst func() bool, build func()) {
	ui.Show(func() bool { return !isFirst() }, func() {
		rowDivider(app)
	}, func() {})
	build()
}

func settingButton(app *state.App, key string, label func() string, primary bool, disabled func() bool, onClick func()) ui.Element {
	sz := typeScale(app)
	el := ui.Button(label).Key(key).Label(label).OnClick(onClick)
	if disabled != nil {
		el.Disabled(disabled)
	}
	off := func() bool { return disabled != nil && disabled() }
	st := s.Of(
		s.Height(28), s.Padding(0, 10), s.Radius(6), s.FontSize(sz.Meta), s.FontWeight(s.Medium),
		s.BorderWidth(1), s.NoShrink(true),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if off() || !primary {
				return p.Inset
			}
			return p.Accent
		}),
		s.TextColor(func() s.Color {
			p := app.Palette.Get()
			if off() {
				return p.Muted
			}
			if primary {
				return p.Paper
			}
			return p.Ink
		}),
		s.BorderColor(func() s.Color {
			p := app.Palette.Get()
			if primary && !off() {
				return p.Accent
			}
			return p.Line
		}),
		s.Disabled(s.Opacity(0.5)),
	)
	if primary {
		st = s.Of(st, s.Hover(s.Background(s.Palette.AccentHover)))
	} else {
		st = s.Of(st, s.Hover(s.Background(s.Palette.SurfaceHover)))
	}
	el.Style(st)
	return el
}

func dangerButton(app *state.App, key string, label func() string, disabled func() bool, onClick func()) ui.Element {
	sz := typeScale(app)
	el := ui.Button(label).Key(key).Label(label).OnClick(onClick)
	if disabled != nil {
		el.Disabled(disabled)
	}
	el.Style(
		s.Height(28), s.Padding(0, 10), s.Radius(6), s.FontSize(sz.Meta), s.FontWeight(s.Medium),
		s.BorderWidth(1), s.NoShrink(true),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
		s.TextColor(func() s.Color {
			p := app.Palette.Get()
			if disabled != nil && disabled() {
				return p.Muted
			}
			return p.Error
		}),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Hover(s.Background(s.Palette.SurfaceHover)),
		s.Disabled(s.Opacity(0.5)),
	)
	return el
}

func squareIconButton(app *state.App, key string, iconName string, label func() string, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Width(28), s.Height(28), s.Radius(6), s.BorderWidth(1),
		s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Hover(s.Background(s.Palette.SurfaceHover), s.BorderColor(s.Palette.BorderStrong)),
	).OnHover(hovered.Set).OnClick(onClick).Key(key).Role(ui.RoleButton).Label(label).Tooltip(label).Children(func() {
		navIcon(iconName).Style(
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
		navIcon(iconName).Style(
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
	sz := typeScale(app)
	return s.Of(
		s.Height(28), s.Padding(0, 10), s.Radius(6), s.MinWidth(80),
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
		s.Height(28), s.Padding(0, 10), s.Radius(6), s.FontSize(sz.Meta), s.MinWidth(120),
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
		if len(options()) > 4 {
			ui.SelectNamed(sel, options, labelOf).Key("setting-select:" + id).Label(tr(labelKey)).Style(selectStyle(app))
			return
		}
		segmentedChoice(app, id, options, labelOf, sel.Get, sel.Set)
	})
}

func segmentedChoice(app *state.App, id string, options func() []string, labelOf func(string) string, get func() string, pick func(string)) {
	ui.DynamicOn(func() string { return strings.Join(options(), "\x00") }, func(string) {
		choices := options()
		ui.Row().Style(
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Radius(8), s.Padding(2), s.Gap(2), s.Align(s.Center),
		).Children(func() {
			for _, choice := range choices {
				value := choice
				active := func() bool { return get() == value }
				ui.Row().Style(
					s.Height(24), s.Padding(0, 10), s.Radius(6), s.Align(s.Center), s.Justify(s.Center),
					s.Cursor(s.CursorPointer),
					s.Background(func() s.Color {
						p := app.Palette.Get()
						if active() {
							return p.Paper
						}
						return s.Transparent
					}),
				).OnClick(func() { pick(value) }).
					Key("setting-choice:" + id + ":" + value).Role(ui.RoleButton).Label(func() string { return labelOf(value) }).Children(func() {
					ui.Text(func() string { return labelOf(value) }).Style(
						s.FontSize(typeScale(app).Meta), s.SingleLine(true),
						s.TextColor(func() s.Color {
							p := app.Palette.Get()
							if active() {
								return p.Ink
							}
							return p.Muted
						}),
					)
				})
			}
		})
	})
}

func (m *model) selectChoicesRow(app *state.App, id, labelKey, hintKey, prefKey, fallback string, choices []string, labelOf func(string) string, parse func(string) any) {
	m.selectRow(app, id, labelKey, hintKey, prefKey, fallback, func() []string { return choices }, labelOf, parse)
}

func (m *model) numberRow(app *state.App, id, labelKey, hintKey, prefKey string, fallback int, defLo, defHi, step float64) {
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

func (m *model) textRow(app *state.App, id, labelKey, hintKey, prefKey string, placeholder func() string, _ bool) {
	draft := ui.NewSignal(m.peek().str(prefKey, ""))
	commit := func() {
		next := strings.TrimSpace(draft.Peek())
		if next == m.peek().str(prefKey, "") {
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
	})
}

func settingStackRow(app *state.App, id string, label func() string, hint func() string, body func()) {
	sz := typeScale(app)
	row := ui.Column().Style(
		s.Width(s.Fill), s.Padding(12, 14), s.Gap(10),
		s.Background(func() s.Color {
			if m := modelOf(app); m != nil && m.highlight.Get() == id {
				return app.Palette.Get().AccentSoft
			}
			return s.Transparent
		}),
	).Key("setting:" + id).Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
			ui.Text(label).Style(
				s.FontSize(sz.Body), s.FontWeight(s.Medium),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			if hint != nil {
				ui.Show(func() bool { return hint() != "" }, func() {
					codeText(app, hint).Style(
						s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}, func() {})
			}
		})
		body()
	})
	registerRowRef(app, id, &row)
}

func (m *model) enumToggleRow(app *state.App, id, labelKey, hintKey, prefKey, onValue, offValue, fallback string) {
	get := func() bool { return m.current().scalarStr(prefKey, fallback) == onValue }
	sig := ui.NewSignal(m.peek().scalarStr(prefKey, fallback) == onValue)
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
	sz := typeScale(app)
	var control func()
	if value != nil {
		control = func() {
			ui.Text(value).Style(
				s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.MaxWidth(320), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
	}
	settingRow(app, id, label, hint, control)
}

func confirmDialog(app *state.App, key string, open *ui.Signal[bool], title, body, action func() string, danger bool, onConfirm func()) {
	sz := typeScale(app)
	ui.Dialog(open, func(panel ui.Element) {
		panel.Style(
			s.Width(420), s.MaxWidth(s.Percent(100)), s.Padding(20), s.Gap(14), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		ui.Text(func() string { return title() }).Style(
			s.FontSize(sz.Title), s.FontWeight(s.Semibold), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Text(func() string { return body() }).Style(
			s.FontSize(sz.Body), s.Wrap(true), s.LineHeight(theme.BodyLineHeight),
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
