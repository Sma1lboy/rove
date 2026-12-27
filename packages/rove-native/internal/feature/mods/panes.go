package mods

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	shared "rove-native/internal/modshared"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func paneView(app *state.App, m *Model, reg *feature.Registry, panes []shared.Pane) {
	sz := kit.Type(app)
	first := panes[0]
	title := first.Name
	if title == "" {
		title = first.Plugin
	}
	ui.Column().Style(s.Width(s.Fill), s.MinHeight(0), s.Grow(1)).Children(func() {
		ui.Row().Style(
			s.Width(s.Fill), s.MinHeight(58), s.Padding(12, 24), s.Gap(12), s.Align(s.Center),
			s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
		).Children(func() {
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
				ui.Text(title).Style(
					s.FontSize(sz.Display), s.FontWeight(s.Semibold), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			})
		})
		offlineBanner(app)
		if errText := m.Err.Get(); errText != "" {
			ui.Row().Style(s.Width(s.Fill), s.Padding(8, 24)).Children(func() {
				kit.ErrorLine(app, errText)
			})
		}
		ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Align(s.Start), s.Justify(s.Center)).Children(func() {
				ui.Column().Style(
					s.Width(s.Fill), s.MaxWidth(860), s.Padding(18, 24, 40, 24), s.Gap(14),
				).Children(func() {
					for _, pane := range panes {
						p := pane
						if len(panes) > 1 {
							titleText(app, p.Title)
						}
						ui.Column().Style(
							s.Width(s.Fill), s.Padding(16), s.Gap(10), s.Radius(12),
							s.Background(func() s.Color { return app.Palette.Get().Surface }),
							s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
						).Key("mod-pane:" + p.Plugin + "/" + p.ID).Children(func() {
							renderNode(app, m, p, p.Tree)
						})
					}
				})
			})
		})
	})
	_ = reg
}

func spaceOf(v int) float32 {
	switch v {
	case 1:
		return 10
	case 2:
		return 14
	case 3:
		return 20
	}
	return 0
}

func toneColor(app *state.App, tone string) s.Color {
	p := app.Palette.Get()
	switch tone {
	case "info":
		return p.Info
	case "success":
		return p.Success
	case "warning":
		return p.Warning
	case "error":
		return p.Error
	case "muted":
		return p.Muted
	}
	return p.Ink
}

func modControlID(kind string, pane shared.Pane, key string) string {
	return kind + ":" + pane.Plugin + "/" + pane.ID + "/" + key
}

func bindControl(el ui.Element, m *Model, id string) ui.Element {
	el.FocusBind(m.Cursor, id).OnFocus(func(on bool) {
		if on {
			m.Cursor.Set(id)
		}
	})
	return el
}

func renderMenu(app *state.App, m *Model, pane shared.Pane, node shared.Node) {
	sz := kit.Type(app)
	id := modControlID("menu", pane, node.Key)
	hovered := ui.NewSignal(false)
	ui.Column().Style(s.Gap(6), s.MinWidth(0)).Children(func() {
		btn := ui.Box().Style(
			s.Height(30), s.Padding(0, 10), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
			s.Cursor(s.CursorPointer), s.BorderWidth(1), s.NoShrink(true),
			s.Background(func() s.Color {
				p := app.Palette.Get()
				if hovered.Get() {
					return p.Hover
				}
				return p.Inset
			}),
			s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		).OnHover(hovered.Set).PopoverMenuButton(func(mu *ui.Menu) {
			for _, item := range node.Items {
				it := item
				text := it.Label
				if it.Checked {
					text = "✓ " + text
				}
				mi := mu.Item(text)
				if it.Disabled {
					mi.Disabled(true)
				} else {
					mi.OnClick(func() {
						m.press(pane.Plugin, pane.ID, it.Key)
					})
				}
			}
			if node.Other != nil {
				other := *node.Other
				mi := mu.Item(other.Label)
				mi.OnClick(func() {
					m.openMenuOther(pane.Plugin, pane.ID, node.Key)
				})
			}
		}, ui.PopoverMenuButtonOptions{Open: m.menuOpenSignal(pane.Plugin, pane.ID, node.Key)}).
			Key(id).Role(ui.RoleButton).Label(func() string { return node.Label })
		btn = bindControl(btn, m, id)
		btn.Children(func() {
			ui.Text(node.Label).Style(
				s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			icons.Icon("chevron-down").Style(
				s.Width(14), s.Height(14),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
		if node.Other != nil && m.menuOtherOpen(pane.Plugin, pane.ID, node.Key) {
			other := *node.Other
			sig := m.draft(pane.Plugin, pane.ID, other.Key, "")
			inputID := modControlID("input", pane, other.Key)
			input := ui.TextInput(sig)
			placeholder := other.Placeholder
			if placeholder == "" {
				placeholder = other.Label
			}
			input.Placeholder(placeholder)
			input.Label(func() string { return other.Label })
			input.Key(inputID)
			input.OnSubmit(func() {
				value := sig.Peek()
				m.submit(pane.Plugin, pane.ID, other.Key, value)
				sig.Set("")
				m.closeMenuOther(pane.Plugin, pane.ID, node.Key)
			})
			input.FocusBind(m.Cursor, inputID)
			input.OnFocus(func(on bool) {
				if on {
					m.Cursor.Set(inputID)
				}
			})
			input.Style(s.Of(kit.Input(app), s.Width(220)))
			input.Focus()
		}
	})
}

func renderNode(app *state.App, m *Model, pane shared.Pane, node shared.Node) {
	sz := kit.Type(app)
	switch node.Type {
	case "box":
		var el ui.Element
		if node.Direction == "row" {
			el = ui.Row()
		} else {
			el = ui.Column()
		}
		st := s.Of(
			s.Gap(spaceOf(node.Gap)), s.Padding(spaceOf(node.Padding)), s.MinWidth(0),
			s.Align(s.Start),
		)
		if node.Direction == "row" {
			st = s.Of(st, s.Align(s.Center), s.Wrap(true))
		}
		if node.Border {
			st = s.Of(st, s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }), s.Radius(10))
		}
		if node.Tint {
			st = s.Of(st, s.Background(func() s.Color { return app.Palette.Get().Inset }))
		}
		if node.Grow {
			st = s.Of(st, s.Grow(1))
		}
		el.Style(st).Children(func() {
			for _, child := range node.Children {
				c := child
				renderNode(app, m, pane, c)
			}
		})
	case "text":
		if node.Chip {
			ui.Box().Style(
				s.Padding(3, 8), s.Radius(999), s.NoShrink(true),
				s.Background(func() s.Color { return app.Palette.Get().Inset }),
			).Children(func() {
				ui.Text(node.Text).Style(
					s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.SingleLine(true),
					s.TextColor(func() s.Color { return toneColor(app, node.Tone) }),
				)
			})
			return
		}
		size := sz.Body
		if node.Small {
			size = sz.Meta
		}
		weight := s.Regular
		if node.Bold {
			weight = s.Semibold
		}
		ui.Text(node.Text).Style(
			s.FontSize(size), s.FontWeight(weight), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
			s.TextColor(func() s.Color { return toneColor(app, node.Tone) }),
		)
	case "button":
		id := modControlID("button", pane, node.Key)
		label := func() string { return node.Label }
		onClick := func() { m.press(pane.Plugin, pane.ID, node.Key) }
		var el ui.Element
		if node.Tone == "error" {
			el = button(app, id, label, kit.DangerQuiet, nil, onClick)
		} else {
			el = button(app, id, label, kit.Neutral, nil, onClick)
		}
		bindControl(el, m, id)
	case "input":
		id := modControlID("input", pane, node.Key)
		sig := m.draft(pane.Plugin, pane.ID, node.Key, node.Value)
		input := ui.TextInput(sig)
		placeholder := node.Placeholder
		if placeholder == "" {
			placeholder = node.Key
		}
		input.Placeholder(placeholder)
		input.Label(func() string { return placeholder })
		input.Key(id)
		input.OnSubmit(func() {
			value := sig.Peek()
			m.submit(pane.Plugin, pane.ID, node.Key, value)
			sig.Set(node.Value)
		})
		input.FocusBind(m.Cursor, id)
		input.OnFocus(func(on bool) {
			if on {
				m.Cursor.Set(id)
			}
		})
		input.Style(s.Of(kit.Input(app), s.Width(280)))
	case "menu":
		renderMenu(app, m, pane, node)
	}
}
