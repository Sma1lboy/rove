package widgets

import (
	"encoding/json"
	"math"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

// The sizes below are the fixed pixels of rove-web's widget-face.tsx: they
// mimic the phone's widget, so they do not follow the UI font size.
const (
	notePoints = 12
	footPoints = 11
	lockPoints = 15
	maxDots    = 42
	maxDepth   = 16
)

var (
	textPoints  = map[string]float32{"small": 12, "body": 14, "title": 18, "large": 36}
	symbolSizes = map[string]float32{"small": 12, "body": 14, "title": 22, "large": 28}
	gaps        = [...]float32{0, 4, 8, 16}
)

type widgetNode struct {
	Type      string          `json:"type"`
	Direction string          `json:"direction"`
	Align     string          `json:"align"`
	Fill      string          `json:"fill"`
	Gap       *int            `json:"gap"`
	Children  []widgetNode    `json:"children"`
	Text      *string         `json:"text"`
	Value     string          `json:"value"`
	Size      string          `json:"size"`
	Tone      string          `json:"tone"`
	Bold      bool            `json:"bold"`
	Lines     int             `json:"lines"`
	Unit      string          `json:"unit"`
	Name      string          `json:"name"`
	Style     string          `json:"style"`
	Marker    string          `json:"marker"`
	Note      string          `json:"note"`
	Label     string          `json:"label"`
	Shape     string          `json:"shape"`
	Max       json.RawMessage `json:"max"`
}

type facePalette struct {
	bg, fg, muted, subtle, accent, line s.Color
	success, warning, danger            s.Color
}

func (p facePalette) painted(bg, text, accent s.Color) facePalette {
	p.bg, p.fg, p.accent = bg, text, accent
	p.muted = bg.Mix(text, 0.75)
	p.subtle = p.muted
	p.line = bg.Mix(text, 0.22)
	return p
}

type drawing struct {
	values map[string]json.RawMessage
	colors *widgetColors
	pal    facePalette
	lock   bool
	now    time.Time
}

func (d drawing) tone(name string) s.Color {
	switch name {
	case "accent":
		return d.pal.accent
	case "muted":
		return d.pal.muted
	case "success":
		return d.pal.success
	case "warning":
		return d.pal.warning
	case "error":
		return d.pal.danger
	}
	return d.pal.fg
}

// ink is a piece's colour: tones do not show on the lock screen.
func (d drawing) ink(tone string) s.Color {
	if d.lock {
		return d.pal.fg
	}
	return d.tone(tone)
}

func parsedColors(c *widgetColors) (bg, text, accent s.Color, ok bool) {
	if c == nil {
		return
	}
	bg, e1 := s.ParseHex(c.Background)
	text, e2 := s.ParseHex(c.Text)
	accent, e3 := s.ParseHex(c.Accent)
	return bg, text, accent, e1 == nil && e2 == nil && e3 == nil
}

func faceView(app *state.App, p theme.Palette, face *widgetFace, size string, at *int64, now time.Time) {
	d := drawing{now: now, lock: size == "lock", pal: facePalette{
		bg: p.Surface, fg: p.Ink, muted: p.Muted, subtle: p.Subtle, accent: p.Accent, line: p.Line,
		success: p.Success, warning: p.Warning, danger: p.Error,
	}}
	var root *widgetNode
	if face != nil {
		d.values, d.colors = face.Values, face.Colors
		if bg, text, accent, ok := parsedColors(face.Colors); ok {
			d.pal = d.pal.painted(bg, text, accent)
		}
		var n widgetNode
		if raw, ok := face.Layouts[size]; ok && json.Unmarshal(raw, &n) == nil {
			root = &n
		}
	}
	frame := []s.Attr{s.Gap(4), s.Overflow(s.Clip), s.MaxWidth(s.Percent(100))}
	foot := []s.Attr{s.FontSize(float32(footPoints)), s.TextColor(d.pal.subtle)}
	if d.lock {
		d.pal.fg, d.pal.bg = p.Paper, d.pal.fg.Alpha(0.8)
		frame = append(frame, s.Width(180), s.Padding(8, 12), s.Radius(6))
		foot = []s.Attr{s.FontSize(float32(notePoints)), s.TextColor(d.pal.fg.Alpha(0.7))}
	} else {
		width, height := float32(340), float32(160)
		switch size {
		case "small":
			width = 160
		case "large":
			height = 356
		}
		frame = append(frame, s.Width(width), s.Height(height), s.Padding(16), s.Radius(22),
			s.Shadow(s.BoxShadow{Y: 20, Blur: 56, Color: shadowColor(app.Palette.Peek())}))
	}
	frame = append(frame, s.Background(d.pal.bg))
	ui.Column().Style(frame...).Children(func() {
		content := func() {
			if root != nil {
				piece(d, *root, false, false, 0)
			}
		}
		if d.lock {
			ui.Column().Style(s.Width(s.Fill)).Children(content)
		} else {
			// A row centring across, not a column justifying: content taller
			// than the card then spills equally above and below, as in
			// rove-web; a column would start it at the top.
			ui.Row().Style(s.Width(s.Fill), s.Grow(1), s.MinHeight(0), s.Align(s.Center)).Children(func() {
				ui.Column().Style(s.Grow(1), s.MinWidth(0)).Children(content)
			})
		}
		text := tr("widgets.never")
		if at != nil {
			text = fill(tr("widgets.syncedAt"), "time", clock(time.UnixMilli(*at)))
		}
		ui.Text(text).Style(foot...)
	})
}

func shadowColor(p theme.Palette) s.Color {
	if p.Dark {
		return s.RGBA(0, 0, 0, 0.6)
	}
	return s.RGBA(0, 0, 0, 0.18)
}

// line is a one-line (or two-line) run that ellipsizes.
func line(text string, size, lines float32, color s.Color, more ...s.Attr) {
	attrs := []s.Attr{s.FontSize(size), s.LineHeight(1.25), s.TextColor(color), s.MinWidth(0), s.Shrink(1), s.Ellipsis("…")}
	if lines == 2 {
		attrs = append(attrs, s.Wrap(true), s.MaxLines(2))
	} else {
		attrs = append(attrs, s.SingleLine(true))
	}
	ui.Text(text).Style(append(attrs, more...)...)
}

func (d drawing) points(size string) float32 {
	if d.lock {
		return lockPoints
	}
	if v, ok := textPoints[size]; ok {
		return v
	}
	return textPoints["body"]
}

// measured is a number with its unit; a large one is emphasised.
func (d drawing) measured(n widgetNode, value string) {
	big := !d.lock && n.Size == "large"
	size, color := d.points(n.Size), d.ink(n.Tone)
	attrs := []s.Attr{s.FontFeatures("tnum")}
	if big {
		attrs = append(attrs, s.FontWeight(s.Semibold))
	}
	if n.Unit == "" {
		line(value, size, 1, color, attrs...)
		return
	}
	gap := float32(4)
	if n.Unit[0] == '%' {
		gap = 0
	}
	ui.Row().Style(s.Gap(gap), s.Align(s.Baseline), s.MinWidth(0)).Children(func() {
		line(value, size, 1, color, attrs...)
		if big {
			line(n.Unit, textPoints["body"], 1, d.pal.muted)
		} else {
			line(n.Unit, size, 1, color)
		}
	})
}

func piece(d drawing, n widgetNode, inRow, beside bool, depth int) {
	if depth > maxDepth {
		return
	}
	switch n.Type {
	case "spacer":
		ui.Box().Style(s.Grow(1))
	case "divider":
		ui.Box().Style(s.MinWidth(1), s.MinHeight(1), s.AlignSelf(s.Stretch), s.NoShrink(true), s.Background(d.pal.line))
	case "stack":
		stack(d, n, inRow, beside, depth)
	case "text":
		text := valueText(d.values[n.Value])
		if n.Text != nil {
			text = *n.Text
		}
		var more []s.Attr
		if n.Bold {
			more = append(more, s.FontWeight(s.Semibold))
		}
		line(text, d.points(n.Size), float32(n.Lines), d.ink(n.Tone), more...)
	case "metric":
		d.measured(n, kit.Grouped(valueNumber(d.values[n.Value])))
	case "symbol":
		size, ok := symbolSizes[n.Size]
		if !ok {
			size = symbolSizes["body"]
		}
		symbolIcon(n.Name).Style(s.Width(size), s.Height(size), s.NoShrink(true), s.TextColor(d.ink(n.Tone)))
	case "date":
		at := time.UnixMilli(int64(valueNumber(d.values[n.Value])))
		var value string
		switch n.Style {
		case "days":
			value = kit.Grouped(float64(daysLeft(at, d.now)))
		case "date":
			value = shortDate(at)
		case "time":
			value = clock(at)
		default:
			value = relative(at, d.now)
		}
		d.measured(n, value)
	case "list":
		list(d, n, inRow)
	case "progress":
		progress(d, n, inRow)
	}
}

func stack(d drawing, n widgetNode, inRow, beside bool, depth int) {
	row := n.Direction == "row"
	inner := d
	filled := n.Fill != "" && !d.lock
	var bg s.Color
	if filled && n.Fill == "soft" {
		bg = d.pal.fg.Alpha(0.12)
	} else if filled {
		// Solid: the card with the face's colours swapped.
		if fbg, text, _, ok := parsedColors(d.colors); ok {
			inner.pal = d.pal.painted(text, fbg, fbg)
			inner.colors = &widgetColors{Background: d.colors.Text, Text: d.colors.Background, Accent: d.colors.Background}
		}
		bg = inner.pal.bg
	}
	gap := 1
	if n.Gap != nil {
		gap = min(max(*n.Gap, 0), len(gaps)-1)
	}
	align := s.Start
	if row {
		align = s.Center
	}
	switch n.Align {
	case "start":
		align = s.Start
	case "center":
		align = s.Center
	case "end":
		align = s.End
	}
	panels, spaced := false, false
	for _, child := range n.Children {
		panels = panels || (row && child.Type == "stack" && child.Fill != "")
		spaced = spaced || (!row && child.Type == "spacer")
	}
	attrs := []s.Attr{s.Gap(gaps[gap]), s.Align(align), s.MinWidth(0)}
	if row || spaced {
		attrs = append(attrs, s.Width(s.Fill))
	}
	if spaced || beside || (filled && inRow) {
		attrs = append(attrs, s.Grow(1))
	}
	if filled {
		attrs = append(attrs, s.Padding(8), s.Radius(8), s.Background(bg))
		if !inRow {
			attrs = append(attrs, s.Width(s.Fill))
		}
	}
	box := ui.Column
	if row {
		box = ui.Row
	}
	box().Style(attrs...).Children(func() {
		for _, child := range n.Children {
			piece(inner, child, row, panels, depth+1)
		}
	})
}

type listItem struct{ Text, Note string }

func list(d drawing, n widgetNode, inRow bool) {
	var raw []json.RawMessage
	if json.Unmarshal(d.values[n.Value], &raw) != nil {
		return
	}
	limit := 3
	var most float64
	if json.Unmarshal(n.Max, &most) == nil && len(n.Max) > 0 {
		limit = max(int(most), 0)
	}
	end := n.Note == "end"
	points := textPoints["body"]
	attrs := []s.Attr{s.Gap(8), s.MinWidth(0)}
	if inRow {
		attrs = append(attrs, s.Grow(1))
	} else {
		attrs = append(attrs, s.Width(s.Fill))
	}
	ui.Column().Style(attrs...).Children(func() {
		for _, one := range raw[:min(limit, len(raw))] {
			var item listItem
			if json.Unmarshal(one, &item.Text) != nil {
				_ = json.Unmarshal(one, &item)
			}
			align := s.Center
			if item.Note != "" && !end {
				align = s.Baseline
			}
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(align), s.MinWidth(0)).Children(func() {
				switch n.Marker {
				case "none":
				case "circle":
					ui.Box().Style(s.Width(14), s.Height(14), s.Radius(7), s.NoShrink(true),
						s.BorderWidth(1.5), s.BorderColor(d.pal.accent))
				default:
					ui.Box().Style(s.Width(6), s.Height(6), s.Radius(3), s.NoShrink(true), s.Background(d.pal.accent))
				}
				body := ui.Column
				if end {
					body = ui.Row
				}
				wrap := []s.Attr{s.Grow(1), s.MinWidth(0)}
				if end {
					wrap = append(wrap, s.Gap(8), s.Align(s.Baseline))
				}
				body().Style(wrap...).Children(func() {
					var more []s.Attr
					if end {
						more = append(more, s.Grow(1))
					}
					if item.Note != "" {
						more = append(more, s.FontWeight(s.Semibold))
					}
					line(item.Text, points, float32(n.Lines), d.pal.fg, more...)
					if item.Note == "" {
						return
					}
					if end {
						line(item.Note, notePoints, 1, d.pal.muted, s.NoShrink(true))
					} else {
						line(item.Note, notePoints, 1, d.pal.muted)
					}
				})
			})
		}
	})
}

func progress(d drawing, n widgetNode, inRow bool) {
	var top float64
	if json.Unmarshal(n.Max, &top) != nil {
		var name string
		_ = json.Unmarshal(n.Max, &name)
		top = valueNumber(d.values[name])
	}
	share := 0.0
	if top > 0 {
		share = math.Min(1, math.Max(0, valueNumber(d.values[n.Value])/top))
	}
	tone := n.Tone
	if tone == "" {
		tone = "accent"
	}
	color := d.ink(tone)
	switch n.Shape {
	case "dots":
		dots(color, min(maxDots, max(0, jsRound(top))), share)
	case "ring":
		ring(d, n, color, float32(share))
	default:
		attrs := []s.Attr{s.Height(6), s.Radius(3), s.Overflow(s.Clip), s.Background(color.Alpha(0.15))}
		if inRow {
			attrs = append(attrs, s.Grow(1), s.MinWidth(0))
		} else {
			attrs = append(attrs, s.Width(s.Fill))
		}
		ui.Box().Style(attrs...).Children(func() {
			ui.Box().Style(s.Width(s.Percent(float32(share*100))), s.Height(6), s.Radius(3), s.Background(color))
		})
	}
}

// dots is a seven-column grid 160 wide with 8 between dots.
func dots(color s.Color, count int, share float64) {
	ui.Column().Style(s.Width(160), s.Gap(8), s.NoShrink(true)).Children(func() {
		for start := 0; start < count; start += 7 {
			ui.Row().Style(s.Gap(8)).Children(func() {
				for i := start; i < min(start+7, count); i++ {
					fill := color
					if float64(i) >= share*float64(count) {
						fill = color.Alpha(0.25)
					}
					ui.Box().Style(s.Width(16), s.Height(16), s.Radius(8), s.Background(fill))
				}
			})
		}
	})
}

// ring is rove-web's 76px SVG ring: radius 17.5 and stroke 3.5 in a 40 box.
func ring(d drawing, n widgetNode, color s.Color, share float32) {
	const size, scale = 76, 76.0 / 40
	ui.Column().Style(s.Width(size), s.Height(size), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center)).
		Draw(func(p *ui.Painter, r ui.Rect) {
			arc := func(to float32, c s.Color) {
				steps := int(math.Ceil(float64(to) * 96))
				if steps == 0 {
					return
				}
				points := make([][2]float32, steps+1)
				for i := range points {
					a := float64(to)*float64(i)/float64(steps)*2*math.Pi - math.Pi/2
					points[i] = [2]float32{
						r.X + r.W/2 + float32(math.Cos(a)*17.5*scale),
						r.Y + r.H/2 + float32(math.Sin(a)*17.5*scale),
					}
				}
				p.StrokePolyline(points, 3.5*scale, c)
			}
			arc(1, color.Alpha(0.15))
			arc(share, color)
		}).Children(func() {
		if n.Label == "" {
			return
		}
		line(kit.Grouped(valueNumber(d.values[n.Label])), 21, 1, d.pal.fg, s.FontWeight(s.Semibold), s.FontFeatures("tnum"))
		if n.Unit != "" {
			line(n.Unit, 10, 1, d.pal.muted)
		}
	})
}
