package widgets

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/editorui"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type node map[string]json.RawMessage

func nodeStr(n node, key string) (string, bool) {
	raw, ok := n[key]
	if !ok {
		return "", false
	}
	var v string
	if json.Unmarshal(raw, &v) != nil {
		return "", false
	}
	return v, true
}

func nodeNum(n node, key string) (float64, bool) {
	raw, ok := n[key]
	if !ok {
		return 0, false
	}
	var v float64
	if json.Unmarshal(raw, &v) != nil {
		return 0, false
	}
	return v, true
}

func nodeBool(n node, key string) bool {
	raw, ok := n[key]
	if !ok {
		return false
	}
	var v bool
	return json.Unmarshal(raw, &v) == nil && v
}

func nodeChildren(n node) []node {
	raw, ok := n["children"]
	if !ok {
		return nil
	}
	var list []json.RawMessage
	if json.Unmarshal(raw, &list) != nil {
		return nil
	}
	out := make([]node, 0, len(list))
	for _, one := range list {
		var child node
		if json.Unmarshal(one, &child) == nil {
			out = append(out, child)
		}
	}
	return out
}

type facePalette struct {
	bg, fg, muted, accent s.Color
}

func faceColors(app *state.App, face *WidgetFace) facePalette {
	p := app.Palette.Get()
	pal := facePalette{bg: p.Surface, fg: p.Ink, muted: p.Muted, accent: p.Accent}
	if face != nil && face.Colors != nil {
		if c, err := s.ParseHex(face.Colors.Background); err == nil {
			pal.bg = c
		}
		if c, err := s.ParseHex(face.Colors.Text); err == nil {
			pal.fg = c
			pal.muted = c.Alpha(0.65)
		}
		if c, err := s.ParseHex(face.Colors.Accent); err == nil {
			pal.accent = c
		}
	}
	return pal
}

func toneColor(app *state.App, pal facePalette, tone string) s.Color {
	p := app.Palette.Peek()
	switch tone {
	case "accent":
		return pal.accent
	case "muted":
		return pal.muted
	case "success":
		return p.Success
	case "warning":
		return p.Warning
	case "error":
		return p.Error
	}
	return pal.fg
}

func valueOf(face *WidgetFace, name string) json.RawMessage {
	if face == nil || face.Values == nil {
		return nil
	}
	return face.Values[name]
}

func valueText(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	var str string
	if json.Unmarshal(raw, &str) == nil {
		return str
	}
	var num float64
	if json.Unmarshal(raw, &num) == nil {
		return fmt.Sprintf("%g", num)
	}
	return ""
}

func valueNumber(raw json.RawMessage) float64 {
	var num float64
	if len(raw) > 0 && json.Unmarshal(raw, &num) == nil {
		return num
	}
	return 0
}

func sizeFont(size string, metric bool) float32 {
	if metric {
		switch size {
		case "title":
			return 24
		case "large":
			return 30
		case "small":
			return 18
		}
		return 21
	}
	switch size {
	case "title":
		return 15
	case "large":
		return 20
	case "small":
		return 11
	}
	return 13
}

func symbolGlyph(name string) string {
	switch name {
	case "check":
		return "✓"
	case "star":
		return "★"
	case "heart":
		return "♥"
	case "bell":
		return "🔔"
	case "calendar":
		return "📅"
	case "clock":
		return "◷"
	case "drop":
		return "💧"
	case "leaf":
		return "🍃"
	case "flame":
		return "🔥"
	case "run":
		return "▶"
	case "book":
		return "📖"
	case "cart":
		return "🛒"
	case "gift":
		return "🎁"
	case "mail":
		return "✉"
	case "chat":
		return "💬"
	case "pin":
		return "📍"
	case "trophy":
		return "🏆"
	}
	return "•"
}

func renderWidgetNode(app *state.App, face *WidgetFace, pal facePalette, n node, depth int) {
	if depth > 6 {
		return
	}
	kind, _ := nodeStr(n, "type")
	tone, _ := nodeStr(n, "tone")
	size, _ := nodeStr(n, "size")
	switch kind {
	case "stack":
		direction, _ := nodeStr(n, "direction")
		gapN, _ := nodeNum(n, "gap")
		align, _ := nodeStr(n, "align")
		fill, _ := nodeStr(n, "fill")
		childPal := pal
		if fill == "soft" {
			childPal.bg = pal.fg.Alpha(0.08)
			childPal.fg = pal.fg
		} else if fill == "solid" {
			childPal.bg = pal.fg
			childPal.fg = pal.bg
			childPal.muted = pal.bg.Alpha(0.65)
		}
		gap := float32(gapN) * 2
		var el ui.Element
		if direction == "row" {
			el = ui.Row().Style(s.Gap(gap), s.Align(s.Center), s.Width(s.Fill))
			if fill != "" {
				el.Style(s.Padding(6), s.Radius(8), s.Background(func() s.Color { return childPal.bg }))
			}
			el.Children(func() {
				for _, child := range nodeChildren(n) {
					renderWidgetNode(app, face, childPal, child, depth+1)
				}
			})
			return
		}
		justify := s.Start
		if align == "center" {
			justify = s.Center
		} else if align == "end" {
			justify = s.End
		}
		el = ui.Column().Style(s.Gap(gap), s.Align(s.Start), s.Width(s.Fill))
		if fill != "" {
			el.Style(s.Padding(8), s.Radius(10), s.Background(func() s.Color { return childPal.bg }))
		}
		el.Children(func() {
			for _, child := range nodeChildren(n) {
				if a, ok := nodeStr(child, "align"); ok {
					if a == "center" {
						justify = s.Center
					} else if a == "end" {
						justify = s.End
					}
				}
				w := ui.Box().Style(s.Width(s.Fill), s.Align(justify)).Children(func() {
					renderWidgetNode(app, face, childPal, child, depth+1)
				})
				_ = w
			}
		})
	case "spacer":
		ui.Box().Style(s.Grow(1), s.MinWidth(4), s.MinHeight(4))
	case "divider":
		ui.Box().Style(s.Width(s.Fill), s.Height(1), s.Background(func() s.Color { return pal.muted.Alpha(0.3) }))
	case "text":
		text, ok := nodeStr(n, "text")
		if valueName, has := nodeStr(n, "value"); has && valueName != "" {
			text = valueText(valueOf(face, valueName))
		}
		if !ok && text == "" {
			return
		}
		bold := nodeBool(n, "bold")
		lines, _ := nodeNum(n, "lines")
		styleAttrs := []s.Attr{
			s.FontSize(func() float32 { return sizeFont(size, false) }),
			s.TextColor(func() s.Color { return toneColor(app, pal, tone) }),
			s.Wrap(lines != 0 && lines != 1),
			s.SingleLine(lines == 0 || lines == 1),
		}
		if bold {
			styleAttrs = append(styleAttrs, s.FontWeight(s.Bold))
		}
		ui.Text(text).Style(styleAttrs...)
	case "metric":
		valueName, _ := nodeStr(n, "value")
		raw := valueOf(face, valueName)
		text := valueText(raw)
		unit, _ := nodeStr(n, "unit")
		if unit != "" {
			text += " " + unit
		}
		ui.Text(text).Style(
			s.FontSize(func() float32 { return sizeFont(size, true) }),
			s.FontWeight(s.Bold),
			s.TextColor(func() s.Color { return toneColor(app, pal, tone) }),
			s.SingleLine(true),
		)
	case "symbol":
		name, _ := nodeStr(n, "name")
		ui.Text(symbolGlyph(name)).Style(
			s.FontSize(func() float32 { return sizeFont(size, true) }),
			s.TextColor(func() s.Color { return toneColor(app, pal, tone) }),
		)
	case "date":
		valueName, _ := nodeStr(n, "value")
		ms := int64(valueNumber(valueOf(face, valueName)))
		kind, _ := nodeStr(n, "style")
		t := time.UnixMilli(ms)
		text := ""
		switch kind {
		case "time":
			text = t.Format("15:04")
		case "date":
			text = t.Format("Jan 2")
		case "days":
			days := int(time.Until(t).Hours() / 24)
			unit, _ := nodeStr(n, "unit")
			text = fmt.Sprintf("%d %s", days, unit)
		default:
			text = t.Format("Jan 2 15:04")
		}
		ui.Text(text).Style(
			s.FontSize(func() float32 { return sizeFont(size, false) }),
			s.TextColor(func() s.Color { return toneColor(app, pal, tone) }),
		)
	case "list":
		valueName, _ := nodeStr(n, "value")
		raw := valueOf(face, valueName)
		var items []json.RawMessage
		if len(raw) == 0 || json.Unmarshal(raw, &items) != nil {
			return
		}
		maxN, ok := nodeNum(n, "max")
		if !ok || maxN <= 0 {
			maxN = 3
		}
		marker, _ := nodeStr(n, "marker")
		noteWhere, _ := nodeStr(n, "note")
		linesN, _ := nodeNum(n, "lines")
		ui.Column().Style(s.Width(s.Fill), s.Gap(3)).Children(func() {
			for i, itemRaw := range items {
				if float64(i) >= maxN {
					break
				}
				text := ""
				note := ""
				var str string
				if json.Unmarshal(itemRaw, &str) == nil {
					text = str
				} else {
					var obj struct {
						Text string `json:"text"`
						Note string `json:"note"`
					}
					if json.Unmarshal(itemRaw, &obj) == nil {
						text = obj.Text
						note = obj.Note
					}
				}
				ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Align(s.Center)).Children(func() {
					if marker != "none" {
						dot := "•"
						if marker == "circle" {
							dot = "○"
						}
						ui.Text(dot).Style(s.FontSize(func() float32 { return sizeFont(size, false) }),
							s.TextColor(func() s.Color { return pal.accent }))
					}
					ui.Text(text).Style(
						s.FontSize(func() float32 { return sizeFont(size, false) }),
						s.Grow(1), s.MinWidth(0), s.SingleLine(linesN == 0 || linesN == 1),
						s.TextColor(func() s.Color { return pal.fg }),
					)
					if note != "" && noteWhere == "end" {
						ui.Text(note).Style(
							s.FontSize(func() float32 { return sizeFont(size, false) - 2 }),
							s.TextColor(func() s.Color { return pal.muted }),
						)
					}
				})
				if note != "" && noteWhere != "end" {
					ui.Text(note).Style(
						s.FontSize(func() float32 { return sizeFont(size, false) - 2 }),
						s.TextColor(func() s.Color { return pal.muted }),
					)
				}
			}
		})
	case "progress":
		valueName, _ := nodeStr(n, "value")
		value := valueNumber(valueOf(face, valueName))
		max := 100.0
		if maxRaw, ok := n["max"]; ok {
			var fixed float64
			if json.Unmarshal(maxRaw, &fixed) == nil {
				max = fixed
			} else {
				var name string
				if json.Unmarshal(maxRaw, &name) == nil && name != "" {
					max = valueNumber(valueOf(face, name))
				}
			}
		}
		if max <= 0 {
			max = 1
		}
		frac := value / max
		if frac > 1 {
			frac = 1
		}
		if frac < 0 {
			frac = 0
		}
		shape, _ := nodeStr(n, "shape")
		color := toneColor(app, pal, tone)
		if shape == "dots" {
			n := int(max)
			if n > 42 {
				n = 42
			}
			filled := int(frac * float64(n))
			var b strings.Builder
			for i := 0; i < n; i++ {
				if i < filled {
					b.WriteString("●")
				} else {
					b.WriteString("○")
				}
			}
			ui.Text(b.String()).Style(s.FontSize(func() float32 { return sizeFont(size, false) }),
				s.TextColor(func() s.Color { return color }))
			return
		}
		if shape == "ring" {
			labelName, _ := nodeStr(n, "label")
			label := fmt.Sprintf("%d%%", int(frac*100))
			if labelName != "" {
				raw := valueOf(face, labelName)
				if txt := valueText(raw); txt != "" {
					unit, _ := nodeStr(n, "unit")
					if unit != "" {
						txt += " " + unit
					}
					label = txt
				}
			}
			ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
				ui.Box().Style(
					s.Width(34), s.Height(34), s.Radius(17),
					s.Background(func() s.Color { return color.Alpha(0.18) }),
					s.Align(s.Center), s.Justify(s.Center),
				).Children(func() {
					ui.Text(fmt.Sprintf("%d%%", int(frac*100))).Style(
						s.FontSize(func() float32 { return sizeFont(size, false) - 2 }),
						s.TextColor(func() s.Color { return color }),
					)
				})
				ui.Text(label).Style(s.FontSize(func() float32 { return sizeFont(size, false) }),
					s.TextColor(func() s.Color { return pal.fg }))
			})
			return
		}
		ui.Box().Style(
			s.Width(s.Fill), s.Height(6), s.Radius(3),
			s.Background(func() s.Color { return pal.fg.Alpha(0.12) }),
		).Children(func() {
			ui.Box().Style(
				s.Width(s.Percent(float32(frac*100))), s.Height(6), s.Radius(3),
				s.Background(func() s.Color { return color }),
			)
		})
	}
}

func faceOfLayout(app *state.App, face *WidgetFace, size string) ui.Element {
	pal := faceColors(app, face)
	return ui.Column().Style(
		s.Width(s.Fill), s.Height(s.Fill), s.Padding(12), s.Gap(3),
		s.Background(func() s.Color { return pal.bg }),
		s.Radius(14),
	).Children(func() {
		if face == nil {
			return
		}
		raw, ok := face.Layouts[size]
		if !ok {
			for _, fallback := range []string{"medium", "small", "large", "lock"} {
				if r, yes := face.Layouts[fallback]; yes {
					raw, ok = r, true
					break
				}
			}
		}
		if !ok {
			return
		}
		var n node
		if json.Unmarshal(raw, &n) == nil {
			renderWidgetNode(app, face, pal, n, 0)
		}
	})
}

func previewSizes(row WidgetRow) []string {
	var sizes []string
	if row.Home != nil {
		for _, sz := range []string{"medium", "small", "large"} {
			if _, ok := row.Home.Layouts[sz]; ok {
				sizes = append(sizes, sz)
			}
		}
	}
	if row.Lock != nil {
		sizes = append(sizes, "lock")
	}
	return sizes
}

func widgetSize(w, h float32, size string) (float32, float32) {
	switch size {
	case "small":
		return 160, 160
	case "large":
		return 330, 340
	case "lock":
		return 330, 74
	}
	return 330, 160
}

func previewWidget(app *state.App, row WidgetRow, size string, now int64) ui.Element {
	w, h := widgetSize(0, 0, size)
	var face *WidgetFace
	if size == "lock" {
		face = row.Lock
	} else if row.Home != nil {
		face = row.Home
		if _, ok := face.Layouts[size]; !ok {
			if _, ok := face.Layouts["medium"]; ok {
				size = "medium"
			} else if _, ok := face.Layouts["small"]; ok {
				size = "small"
			} else if _, ok := face.Layouts["large"]; ok {
				size = "large"
			}
		}
	}
	w, h = widgetSize(0, 0, size)
	_ = now
	return ui.Column().Style(s.Width(s.Fill), s.Align(s.Center)).Children(func() {
		ui.Box().Style(s.Width(w), s.Height(h), s.MaxWidth(s.Percent(100))).Children(func() {
			faceOfLayout(app, face, size)
		})
	})
}

func sidebarRow(app *state.App, m *Model) {
	sz := editorui.TypeScale(app)
	ui.Show(func() bool { return app.Page.Get() == "widgets" || m.rev.Get() >= 0 }, func() {
		hover := ui.NewSignal(false)
		ui.Column().Style(s.Width(s.Fill), s.Padding(2, 8, 4, 8)).Children(func() {
			active := func() bool { return app.Page.Get() == "widgets" }
			row := ui.ButtonBase().Key("widgets-open").Role(ui.RoleButton).
				Label(func() string { return tr("widgets.dialog") }).
				OnHover(hover.Set).
				OnClick(func() { app.Page.Set("widgets") }).
				Style(
					s.Width(s.Fill), s.Height(28), s.Padding(0, 8), s.Gap(6), s.Align(s.Center), s.Justify(s.Start),
					s.Radius(8), s.Cursor(s.CursorPointer),
					s.Background(func() s.Color {
						if active() {
							return app.Palette.Get().AccentSoft
						}
						if hover.Get() {
							return app.Palette.Get().Hover
						}
						return s.Transparent
					}),
				)
			row.Children(func() {
				ui.Text("▦").Style(
					s.FontSize(sz.Meta),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				ui.Text(func() string { return tr("widgets.dialog") }).Style(
					s.FontSize(sz.Meta), s.Grow(1), s.SingleLine(true), s.Justify(s.Start),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			})
		})
	}, func() {})
}

func pageView(app *state.App, m *Model) {
	if c := ui.Current(); c != nil {
		m.ctx = c
	}
	ui.AfterFrame(func() {
		if !m.subscribed {
			m.subscribe()
		}
	})
	ui.OnCleanup(func() { m.unsubscribe() })
	sz := editorui.TypeScale(app)
	ui.ScrollView().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		ui.Column().Style(
			s.Width(s.Fill), s.MaxWidth(760), s.Padding(16, 20), s.Gap(12), s.Align(s.Start),
		).Children(func() {
			ui.Text(func() string { return tr("widgets.dialog") }).Style(
				s.FontSize(sz.Title), s.FontWeight(s.Bold),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Text(func() string { return tr("widgets.addOnPhone") }).Style(
				s.FontSize(sz.Meta), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			ui.Show(func() bool {
				m.rev.Get()
				return m.loading && !m.loaded
			}, func() {
				editorui.PendingRows(app, 5, 6, 0, 6, 0)
			}, func() {
				ui.Show(func() bool {
					m.rev.Get()
					return m.failed && !m.loaded
				}, func() {
					editorui.ErrorRow(app, func() string {
						m.rev.Get()
						return fill(tr("widgets.syncFailed"), "error", m.err)
					}, func() { m.retry() }, "widgets-retry", 4, 0, 4, 0)
				}, func() {
					ui.Show(func() bool {
						m.rev.Get()
						return len(m.rows.Get()) == 0
					}, func() {
						editorui.PlaceholderLine(app, func() string { return tr("widgets.none") })
					}, func() {
						ui.Dynamic(func() {
							m.rev.Get()
							rows := append([]WidgetRow(nil), m.rows.Get()...)
							for _, row := range rows {
								widgetGroup(app, m, row, sz)
							}
						})
					})
				})
			})
		})
	})
}

func widgetGroup(app *state.App, m *Model, row WidgetRow, sz theme.TypeScale) {
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(12), s.Gap(8), s.Radius(10),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
			ui.Text(row.Title).Style(
				s.FontSize(14), s.FontWeight(s.Medium),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			if row.Mod != "" && row.Mod != row.Title {
				ui.Text(row.Mod).Style(
					s.FontSize(12),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			}
		})
		sizes := previewSizes(row)
		pick := m.sizeFor(row)
		chosen := func() string {
			cur := pick.Get()
			for _, one := range sizes {
				if one == cur {
					return cur
				}
			}
			if len(sizes) > 0 {
				return sizes[0]
			}
			return "medium"
		}
		if len(sizes) > 0 {
			ui.Dynamic(func() {
				pick.Get()
				previewWidget(app, row, chosen(), time.Now().UnixMilli())
			})
			if len(sizes) > 1 {
				ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Justify(s.Center)).Children(func() {
					for _, one := range sizes {
						size := one
						ui.Button(func() string { return tr("widgets.sizes." + size) }).Key("widget-size:" + row.Widget + ":" + size).
							OnClick(func() { pick.Set(size) }).
							Style(append(editorui.ButtonStyle(app, 24),
								s.Dynamic(func() s.Attr {
									if chosen() == size {
										return s.Background(s.Palette.AccentSoft)
									}
									return s.Attr{}
								}))...)
					}
				})
			}
		}
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
				ui.Text(func() string { return tr("widgets.synced") }).Style(
					s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				ui.Text(func() string {
					if row.At == nil {
						return tr("widgets.never")
					}
					text := fill(tr("widgets.syncedAt"), "time", time.UnixMilli(*row.At).Format("Jan 2 15:04"))
					if row.ExpiresAt != nil && *row.ExpiresAt <= time.Now().UnixMilli() {
						text += " · " + tr("widgets.stale")
					}
					return text
				}).Style(s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
				ui.Show(func() bool { return row.Error != "" }, func() {
					ui.Text(func() string { return fill(tr("widgets.failed"), "error", row.Error) }).Style(
						s.FontSize(12), s.Wrap(true),
						s.TextColor(func() s.Color { return editorui.ErrorInk(app) }),
					)
				}, func() {})
				ui.Show(func() bool { return row.State == "paused" }, func() {
					ui.Text(func() string { return tr("widgets.paused") }).Style(
						s.FontSize(12), s.Wrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}, func() {})
			})
			ui.Button(func() string {
				if m.busy[row.Widget] {
					return tr("widgets.refreshing")
				}
				return tr("widgets.refresh")
			}).Key("widget-refresh:" + row.Widget).
				Disabled(func() bool { m.rev.Get(); return m.busy[row.Widget] }).
				OnClick(func() { m.refresh(row.Widget) }).
				Style(editorui.ButtonStyle(app, 28)...)
		})
	})
}
