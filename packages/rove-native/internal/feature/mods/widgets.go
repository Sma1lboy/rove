package mods

import (
	"encoding/json"
	"math"
	"strconv"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	shared "rove-native/internal/modshared"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func widgetsDialogContent(app *state.App, m *Model) {
	sz := kit.Type(app)
	state := m.Widgets.Get()
	kit.Title(app, func() string { return i18n.T("mods.widgetsDialog") })
	if !state.Loaded && state.Err == "" {
		kit.Note(app, i18n.T("mods.widgetsLoading"))
		return
	}
	if state.Err != "" {
		kit.ErrorLine(app, tf("mods.widgetsFailed", "error", state.Err))
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
			button(app, "mods-widgets-retry", func() string { return i18n.T("mods.retry") }, kit.Neutral, nil, m.loadWidgets)
		})
		return
	}
	modID := m.WidgetsMod.Get()
	rows := make([]shared.WidgetRow, 0, len(state.Rows))
	for _, row := range state.Rows {
		if modID == "" || row.Widget == modID || strings.HasPrefix(row.Widget, modID+".") {
			rows = append(rows, row)
		}
	}
	if len(rows) == 0 {
		kit.Note(app, i18n.T("mods.widgetsNone"))
	} else {
		ui.Column().Style(s.Width(s.Fill), s.MaxHeight(460), s.Gap(14)).Children(func() {
			for _, row := range rows {
				r := row
				ui.Column().Style(s.Width(s.Fill), s.Gap(10)).Children(func() {
					ui.Text(r.Title).Style(
						s.FontSize(sz.Body), s.FontWeight(s.Semibold), s.Wrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
					if r.Mod != "" && r.Mod != r.Title {
						kit.Note(app, r.Mod)
					}
					if r.Home != nil || r.Lock != nil {
						widgetPreview(app, r)
					}
					synced := i18n.T("mods.widgetsNever")
					if r.At != nil {
						synced = i18n.T("mods.widgetsSynced") + " · " + time.UnixMilli(*r.At).Format("15:04")
						if r.ExpiresAt != nil && *r.ExpiresAt <= time.Now().UnixMilli() {
							synced += " · " + i18n.T("mods.widgetsStale")
						}
					}
					if r.Error != "" {
						kit.ErrorLine(app, tf("mods.widgetsFailed", "error", r.Error))
					}
					ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Justify(s.SpaceBetween)).Children(func() {
						kit.Note(app, synced)
						widgetID := r.Widget
						button(app, "mods-widget-refresh:"+widgetID, func() string { return i18n.T("mods.widgetsRefresh") }, kit.Neutral, nil, func() {
							m.refreshWidget(widgetID)
						})
					})
				})
			}
		})
	}
	kit.Note(app, i18n.T("mods.widgetsAddOnPhone"))
	kit.Actions(func() {
		button(app, "mods-widgets-close", func() string { return i18n.T("mods.close") }, kit.Neutral, nil, m.closeWidgets)
	})
}

func widgetPreview(app *state.App, row shared.WidgetRow) {
	if row.Home != nil {
		layouts := row.Home.Layouts
		layout := "medium"
		if layouts[layout] == nil {
			for _, key := range []string{"small", "large"} {
				if layouts[key] != nil {
					layout = key
					break
				}
			}
		}
		if layouts[layout] != nil {
			renderWidgetFace(app, row.Home, layout, false)
			return
		}
	}
	if row.Lock != nil && row.Lock.Layouts["lock"] != nil {
		renderWidgetFace(app, row.Lock, "lock", true)
	}
}

func renderWidgetFace(app *state.App, face *shared.WidgetFace, layout string, lock bool) {
	node := face.Layouts[layout]
	if node == nil {
		return
	}
	width := float32(320)
	height := float32(150)
	if lock {
		width = 220
		height = 86
	} else if layout == "small" {
		width = 160
		height = 160
	} else if layout == "large" {
		width = 320
		height = 270
	}
	ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center)).Children(func() {
		ui.Column().Style(
			s.Width(width), s.MinHeight(height), s.Padding(14), s.Radius(18),
			s.Background(func() s.Color { return app.Palette.Get().Paper }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		).Children(func() {
			renderWidgetNode(app, *node, face.Values)
		})
	})
}

func widgetSpace(v int) float32 {
	switch v {
	case 1:
		return 6
	case 2:
		return 10
	case 3:
		return 14
	}
	return 0
}

func widgetToneColor(app *state.App, tone string) s.Color {
	p := app.Palette.Get()
	switch tone {
	case "accent":
		return p.Accent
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

func widgetSize(app *state.App, size string) float32 {
	sz := kit.Type(app)
	switch size {
	case "small":
		return sz.Meta()
	case "title":
		return sz.Title()
	case "large":
		return sz.Display()
	}
	return sz.Body()
}

func widgetNumber(v any) float64 {
	switch n := v.(type) {
	case float64:
		return n
	case int:
		return float64(n)
	case int64:
		return float64(n)
	case json.Number:
		f, _ := n.Float64()
		return f
	case string:
		f, _ := strconv.ParseFloat(n, 64)
		return f
	}
	return 0
}

func widgetText(v any) string {
	switch t := v.(type) {
	case string:
		return t
	case float64:
		if t == math.Trunc(t) {
			return strconv.FormatInt(int64(t), 10)
		}
		return strconv.FormatFloat(t, 'f', -1, 64)
	case nil:
		return ""
	default:
		return ""
	}
}

var widgetSymbolIcons = map[string]string{
	"check":    "check",
	"star":     "star-filled",
	"heart":    "heart-filled",
	"bell":     "bell",
	"calendar": "calendar",
	"clock":    "clock",
	"drop":     "droplet",
	"leaf":     "leaf",
	"flame":    "flame",
	"run":      "run",
	"book":     "book",
	"cart":     "shopping-cart",
	"gift":     "gift",
	"mail":     "mail",
	"chat":     "message-circle",
	"pin":      "map-pin",
	"trophy":   "trophy",
}

func widgetFaceItemList(v any) []map[string]string {
	raw, ok := v.([]any)
	if ok {
		out := make([]map[string]string, 0, len(raw))
		for _, item := range raw {
			switch t := item.(type) {
			case string:
				out = append(out, map[string]string{"text": t})
			case map[string]any:
				text := widgetText(t["text"])
				note := widgetText(t["note"])
				out = append(out, map[string]string{"text": text, "note": note})
			}
		}
		return out
	}
	if s, ok := v.(string); ok && s != "" {
		return []map[string]string{{"text": s}}
	}
	return nil
}

func renderWidgetNode(app *state.App, node shared.WidgetNode, values map[string]any) {
	sz := kit.Type(app)
	tone := widgetToneColor(app, node.Tone)
	switch node.Type {
	case "stack":
		var el ui.Element
		if node.Direction == "row" {
			el = ui.Row()
		} else {
			el = ui.Column()
		}
		align := s.Start
		switch node.Align {
		case "center":
			align = s.Center
		case "end":
			align = s.End
		}
		if node.Direction == "row" && node.Align == "" {
			align = s.Center
		}
		st := s.Of(s.Width(s.Fill), s.Gap(widgetSpace(node.Gap)), s.Align(align), s.MinWidth(0))
		if node.Fill != "" {
			st = s.Of(st, s.Padding(8), s.Radius(8),
				s.Background(func() s.Color { return app.Palette.Get().Inset }))
		}
		el.Style(st).Children(func() {
			for _, child := range node.Children {
				renderWidgetNode(app, child, values)
			}
		})
	case "spacer":
		ui.Box().Style(s.Height(8), s.Grow(1))
	case "divider":
		ui.Box().Style(s.Width(s.Fill), s.Height(1),
			s.Background(func() s.Color { return app.Palette.Get().Line }))
	case "text":
		text := node.Text
		if node.Value != "" {
			text = widgetText(values[node.Value])
		}
		if text == "" {
			return
		}
		weight := s.Regular
		if node.Bold {
			weight = s.Semibold
		}
		st := s.Of(
			s.FontSize(widgetSize(app, node.Size)), s.FontWeight(weight), s.LineHeight(theme.BodyLineHeight),
			s.TextColor(func() s.Color { return tone }),
		)
		if node.Lines <= 1 {
			st = s.Of(st, s.SingleLine(true))
		} else {
			st = s.Of(st, s.Wrap(true))
		}
		ui.Text(text).Style(st)
	case "metric":
		value := widgetNumber(values[node.Value])
		num := strconv.Itoa(int(math.Round(value)))
		if value != math.Trunc(value) {
			num = strconv.FormatFloat(value, 'f', 1, 64)
		}
		weight := s.Regular
		if node.Size == "large" {
			weight = s.Semibold
		}
		ui.Row().Style(s.Gap(4), s.Align(s.Baseline)).Children(func() {
			ui.Text(num).Style(
				s.FontSize(widgetSize(app, node.Size)), s.FontWeight(weight),
				s.TextColor(func() s.Color { return tone }),
			)
			if node.Unit != "" {
				ui.Text(node.Unit).Style(
					s.FontSize(sz.Meta),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			}
		})
	case "symbol":
		iconName := widgetSymbolIcons[node.Name]
		if iconName == "" {
			iconName = "star-filled"
		}
		size := float32(18)
		if node.Size == "title" || node.Size == "large" {
			size = 26
		}
		icons.Icon(iconName).Style(
			s.Width(size), s.Height(size), s.NoShrink(true),
			s.TextColor(func() s.Color { return tone }),
		)
	case "date":
		value := widgetNumber(values[node.Value])
		if value <= 0 {
			return
		}
		at := time.UnixMilli(int64(value))
		text := at.Format("15:04")
		switch node.Style {
		case "date":
			text = at.Format("Jan 2")
		case "days":
			today := time.Now()
			midnight := time.Date(today.Year(), today.Month(), today.Day(), 0, 0, 0, 0, today.Location())
			target := time.Date(at.Year(), at.Month(), at.Day(), 0, 0, 0, 0, at.Location())
			days := int(math.Round(target.Sub(midnight).Hours() / 24))
			text = strconv.Itoa(days)
			if node.Unit != "" {
				text += " " + node.Unit
			}
		case "relative":
			minutes := int(math.Round(at.Sub(time.Now()).Minutes()))
			if minutes < 0 {
				text = strconv.Itoa(-minutes) + "m"
			} else {
				text = strconv.Itoa(minutes) + "m"
			}
		}
		ui.Text(text).Style(
			s.FontSize(widgetSize(app, node.Size)), s.FontWeight(s.Semibold),
			s.TextColor(func() s.Color { return tone }),
		)
	case "list":
		items := widgetFaceItemList(values[node.Value])
		max := int(widgetNumber(node.Max))
		if max <= 0 {
			max = 3
		}
		if len(items) > max {
			items = items[:max]
		}
		ui.Column().Style(s.Width(s.Fill), s.Gap(5)).Children(func() {
			for _, item := range items {
				it := item
				ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Baseline)).Children(func() {
					if node.Marker != "none" {
						marker := s.Width(5)
						if node.Marker == "circle" {
							marker = s.Width(10)
						}
						ui.Box().Style(marker, s.Height(5), s.Radius(999), s.NoShrink(true),
							s.Background(func() s.Color { return app.Palette.Get().Accent }))
					}
					ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(1)).Children(func() {
						ui.Text(it["text"]).Style(
							s.FontSize(sz.Body), s.Wrap(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						)
						if it["note"] != "" {
							ui.Text(it["note"]).Style(
								s.FontSize(sz.Meta), s.Wrap(true),
								s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
							)
						}
					})
				})
			}
		})
	case "progress":
		value := widgetNumber(values[node.Value])
		max := 0.0
		switch m := node.Max.(type) {
		case float64:
			max = m
		case string:
			max = widgetNumber(values[m])
		}
		share := float32(0)
		if max > 0 {
			share = float32(math.Min(1, math.Max(0, value/max)))
		}
		if node.Shape == "dots" {
			dots := int(math.Min(42, math.Max(0, math.Round(max))))
			ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(4)).Children(func() {
				for i := 0; i < dots; i++ {
					filled := float64(i) < float64(share)*float64(dots)
					ui.Box().Style(s.Width(7), s.Height(7), s.Radius(999),
						s.Background(func() s.Color {
							if filled {
								return widgetToneColor(app, node.Tone)
							}
							return app.Palette.Get().Inset
						}))
				}
			})
			return
		}
		if node.Shape == "ring" {
			ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Box().Style(
					s.Width(38), s.Height(38), s.Radius(999), s.Align(s.Center), s.Justify(s.Center),
					s.BorderWidth(3), s.BorderColor(func() s.Color { return widgetToneColor(app, node.Tone) }),
				).Children(func() {
					label := node.Label
					if label != "" {
						ui.Text(strconv.Itoa(int(math.Round(widgetNumber(values[label]))))).Style(
							s.FontSize(sz.Meta), s.FontWeight(s.Semibold),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						)
					}
				})
				if node.Unit != "" {
					ui.Text(node.Unit).Style(s.FontSize(sz.Meta),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
				}
			})
			return
		}
		ui.Row().Style(s.Width(s.Fill), s.Height(6), s.Radius(999), s.Background(func() s.Color {
			return app.Palette.Get().Inset
		})).Children(func() {
			if share > 0 {
				ui.Box().Style(s.Width(s.Percent(share*100)), s.Height(6), s.Radius(999),
					s.Background(func() s.Color { return widgetToneColor(app, node.Tone) }))
			}
		})
	}
}
