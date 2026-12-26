package avatar

import (
	"fmt"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/theme"
)

func ShapeLabel(id string) string {
	return i18n.T("avatar.shape." + id)
}

func FreeLook(worn []Look) Look {
	shapes := map[string]int{}
	colors := map[string]int{}
	for _, l := range worn {
		if validPart(l.Shape) && shapeProfiles[l.Shape] != nil {
			shapes[l.Shape]++
		}
		if validHex(l.Color) {
			colors[normalizeHex(l.Color)]++
		}
	}
	bestShape := shapeIDs[0]
	for _, id := range shapeIDs {
		if shapes[id] < shapes[bestShape] {
			bestShape = id
		}
	}
	bestColor := bodyColors[0]
	for _, c := range bodyColors {
		if colors[c] < colors[bestColor] {
			bestColor = c
		}
	}
	return Look{Shape: bestShape, Color: bestColor}
}

func LookPicker(pal theme.Palette, repo string, look Look, onChange func(Look), scales ...theme.TypeScale) ui.Element {
	sz := theme.Type(func() float64 { return 14 })
	if len(scales) > 0 {
		sz = scales[0]
	}
	base := look
	base.Character = ""
	base.Hair = ""
	if base.Shape == "" {
		base.Shape = resolve(repo, look).shape.id
	}
	if !validHex(base.Color) {
		res := resolve(repo, look)
		hex := strings.ToLower(hexOf(res.ink))
		if hex != "" {
			base.Color = hex
		}
	}
	row := ui.Column().Style(s.Width(s.Fill), s.Gap(10))
	row.Children(func() {
		ui.Text(func() string { return i18n.T("avatar.lookShape") }).Style(
			s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.LineHeight(theme.BodyLineHeight),
			s.TextColor(func() s.Color { return pal.Muted }),
		)
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Wrap(true)).Children(func() {
			for _, id := range shapeIDs {
				shape := id
				selected := func() bool { return base.Shape == shape }
				hovered := ui.NewSignal(false)
				item := base
				item.Shape = shape
				label := func() string { return i18n.T("avatar.shape." + shape) }
				ui.Box().Style(
					s.Width(44), s.Height(44), s.Radius(10),
					s.Align(s.Center), s.Justify(s.Center),
					s.Cursor(s.CursorPointer),
					s.BorderWidth(1),
					s.BorderColor(func() s.Color {
						if selected() {
							return pal.Accent
						}
						if hovered.Get() {
							return pal.LineActive
						}
						return pal.Line
					}),
					s.Background(func() s.Color {
						if selected() {
							return pal.AccentSoft
						}
						if hovered.Get() {
							return pal.Hover
						}
						return s.Transparent
					}),
				).Key("avatar-shape-" + shape).Role(ui.RoleButton).Label(label).Tooltip(label).
					OnHover(hovered.Set).
					OnClick(func() {
						next := base
						next.Shape = shape
						onChange(next)
					}).Children(func() {
					ui.Box().Style(s.Width(34), s.Height(34)).Children(func() {
						View(Props{Repo: repo, Look: item, Pose: Idle, Size: 34, Still: true})
					})
				})
			}
		})
		ui.Text(func() string { return i18n.T("avatar.lookColor") }).Style(
			s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.LineHeight(theme.BodyLineHeight),
			s.TextColor(func() s.Color { return pal.Muted }),
		)
		ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Wrap(true), s.Align(s.Center)).Children(func() {
			colors := append([]string(nil), bodyColors...)
			current := strings.ToLower(base.Color)
			has := false
			for _, c := range colors {
				if c == current {
					has = true
					break
				}
			}
			if current != "" && !has {
				colors = append(colors, current)
			}
			for _, hex := range colors {
				c := hex
				selected := func() bool { return strings.EqualFold(base.Color, c) }
				hovered := ui.NewSignal(false)
				ui.Box().Style(
					s.Width(28), s.Height(28), s.Radius(999), s.Padding(2),
					s.Align(s.Center), s.Justify(s.Center),
					s.Cursor(s.CursorPointer),
					s.BorderWidth(2),
					s.BorderColor(func() s.Color {
						if selected() {
							return pal.Accent
						}
						if hovered.Get() {
							return pal.LineActive
						}
						return s.Transparent
					}),
				).Key("avatar-color-" + c).Role(ui.RoleButton).Label(func() string { return c }).Tooltip(func() string { return c }).
					OnHover(hovered.Set).
					OnClick(func() {
						next := base
						next.Color = c
						onChange(next)
					}).Children(func() {
					ui.Box().Style(s.Width(18), s.Height(18), s.Radius(999), s.Background(s.Hex(c)))
				})
			}
		})
	})
	return row
}

func hexOf(c s.Color) string {
	if !c.IsSet() {
		return ""
	}
	return fmt.Sprintf("#%02x%02x%02x", c.R, c.G, c.B)
}
