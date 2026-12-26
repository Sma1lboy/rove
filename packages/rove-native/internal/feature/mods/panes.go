package mods

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	shared "rove-native/internal/mods"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func paneView(app *state.App, m *Model, reg *feature.Registry, panes []shared.Pane) {
	sz := typeScale(app)
	first := panes[0]
	title := first.Title
	if title == "" {
		title = first.Name
	}
	if title == "" {
		title = first.Plugin
	}
	ui.Column().Style(s.Width(s.Fill), s.MinHeight(0), s.Grow(1)).Children(func() {
		ui.Row().Style(
			s.Width(s.Fill), s.MinHeight(58), s.Padding(12, 24), s.Gap(12), s.Align(s.Center),
			s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
		).Children(func() {
			secondaryButton(app, "mods-pane-back", func() string { return i18n.T("mods.pane.back") }, nil, func() {
				app.ModFocus.Set("")
			})
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
				ui.Text(title).Style(
					s.FontSize(sz.Display), s.FontWeight(s.Semibold), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				if first.Plugin != "" {
					subtleText(app, first.Plugin)
				}
			})
		})
		offlineBanner(app)
		if errText := m.Err.Get(); errText != "" {
			ui.Row().Style(s.Width(s.Fill), s.Padding(8, 24)).Children(func() {
				errorLine(app, errText)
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
		return 8
	case 2:
		return 12
	case 3:
		return 16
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

func renderNode(app *state.App, m *Model, pane shared.Pane, node shared.Node) {
	sz := typeScale(app)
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
		key := "mod-button:" + pane.Plugin + "/" + pane.ID + "/" + node.Key
		label := func() string { return node.Label }
		onClick := func() { m.press(pane.Plugin, pane.ID, node.Key) }
		if node.Tone == "error" {
			dangerButton(app, key, label, nil, onClick)
		} else {
			secondaryButton(app, key, label, nil, onClick)
		}
	case "input":
		sig := m.draft(pane.Plugin, pane.ID, node.Key, node.Value)
		input := ui.TextInput(sig)
		if node.Placeholder != "" {
			input.Placeholder(node.Placeholder)
		} else {
			input.Placeholder(node.Key)
		}
		input.Label(func() string { return node.Placeholder })
		input.Key("mod-input:" + pane.Plugin + "/" + pane.ID + "/" + node.Key)
		input.OnSubmit(func() {
			value := sig.Peek()
			m.submit(pane.Plugin, pane.ID, node.Key, value)
			sig.Set(node.Value)
		})
		input.Style(s.Of(textInputStyle(app), s.Width(280)))
	case "menu":
		ui.Column().Style(s.Gap(6)).Children(func() {
			if node.Label != "" {
				noteText(app, node.Label)
			}
			ui.Row().Style(s.Wrap(true), s.Gap(6), s.Align(s.Center)).Children(func() {
				for _, item := range node.Items {
					it := item
					text := it.Label
					if it.Checked {
						text = "✓ " + text
					}
					choiceButton(app, "mod-menu:"+pane.Plugin+"/"+pane.ID+"/"+it.Key, text, it.Checked, it.Disabled, func() {
						m.press(pane.Plugin, pane.ID, it.Key)
					})
				}
			})
			if node.Other != nil {
				other := node.Other
				sig := m.draft(pane.Plugin, pane.ID, other.Key, "")
				placeholder := other.Placeholder
				if placeholder == "" {
					placeholder = other.Label
				}
				ui.Row().Style(s.Wrap(true), s.Gap(6), s.Align(s.Center)).Children(func() {
					input := ui.TextInput(sig)
					input.Placeholder(placeholder)
					input.Label(func() string { return other.Label })
					input.Key("mod-menu-other:" + pane.Plugin + "/" + pane.ID + "/" + other.Key)
					input.OnSubmit(func() {
						value := sig.Peek()
						m.submit(pane.Plugin, pane.ID, other.Key, value)
						sig.Set("")
					})
					input.Style(s.Of(textInputStyle(app), s.Width(220)))
					secondaryButton(app, "mod-menu-other-submit:"+pane.Plugin+"/"+pane.ID+"/"+other.Key,
						func() string { return i18n.T("mods.pane.submit") }, nil, func() {
							value := sig.Peek()
							m.submit(pane.Plugin, pane.ID, other.Key, value)
							sig.Set("")
						})
				})
			}
		})
	}
}
