package main

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
)

func f(v any) float32 { x, _ := v.(float64); return float32(x) }

func length(v any) s.Length {
	switch t := v.(type) {
	case float64:
		if t < 0 {
			return s.Offset(float32(t))
		}
		return s.Px(float32(t))
	case string:
		switch t {
		case "auto":
			return s.Auto
		case "fit":
			return s.Fit
		case "min":
			return s.MinContent
		case "max":
			return s.MaxContent
		case "100%":
			return s.Fill
		}
		var p float32
		for i, c := 0, float32(0); i < len(t) && t[i] != '%'; i++ {
			switch {
			case t[i] == '.':
				c = 1
			case c > 0:
				c /= 10
				p += c * float32(t[i]-'0')
			case t[i] >= '0' && t[i] <= '9':
				p = p*10 + float32(t[i]-'0')
			}
		}
		if t[0] == '-' {
			p = -p
		}
		return s.Percent(p)
	}
	return s.Auto
}

func align(v any) s.Alignment {
	return map[any]s.Alignment{"start": s.Start, "end": s.End, "center": s.Center, "stretch": s.Stretch, "baseline": s.Baseline, "between": s.SpaceBetween, "around": s.SpaceAround, "evenly": s.SpaceEvenly}[v]
}

func tracks(v any) s.TrackList {
	var out []s.Track
	for _, x := range v.([]any) {
		t := x.([]any)
		switch t[0] {
		case "fr":
			k := s.Fr(f(t[1]))
			if t[2] == "min" {
				k = k.MinContent()
			} else if m := f(t[2]); m > 0 {
				k = k.Min(m)
			}
			out = append(out, k)
		case "fit":
			out = append(out, s.FitContent())
		case "pct":
			out = append(out, s.PercentTrack(f(t[1])))
		default:
			out = append(out, s.Fixed(f(t[1])))
		}
	}
	return s.Tracks(out...)
}

func hex(v any) s.Color {
	t, _ := v.(string)
	c, err := s.ParseHex(t)
	if err != nil {
		return s.Transparent
	}
	return c
}

func margin(v any) float32 {
	if v == "a" {
		return s.AutoMargin
	}
	return f(v)
}

var cursors = map[any]s.CursorShape{"pointer": s.CursorPointer, "text": s.CursorText, "default": s.CursorDefault, "grab": s.CursorGrab, "not-allowed": s.CursorNotAllowed, "zoom-in": s.CursorZoomIn, "zoom-out": s.CursorZoomOut, "col-resize": s.CursorResizeColumn, "row-resize": s.CursorResizeRow}

const maxLayer = 1<<14 - 1

func attr(m map[string]any) s.Attr {
	var a []s.Attr
	add := func(x ...s.Attr) { a = append(a, x...) }
	sub := func(v any) []s.Attr { return []s.Attr{attr(v.(map[string]any))} }
	for k, v := range m {
		switch k {
		case "dir":
			if v == "h" {
				add(s.Direction(s.Horizontal))
			} else {
				add(s.Direction(s.Vertical))
			}
		case "rev":
			add(s.Reverse(true))
		case "wrap":
			add(s.Wrap(true))
		case "ai":
			add(s.Align(align(v)))
		case "jc":
			add(s.Justify(align(v)))
		case "ac":
			add(s.AlignContent(align(v)))
		case "ji":
			add(s.JustifyItems(align(v)))
		case "as":
			add(s.AlignSelf(align(v)))
		case "js":
			add(s.JustifySelf(align(v)))
		case "cols":
			add(s.Columns(tracks(v)))
		case "rows":
			add(s.Rows(tracks(v)))
		case "arows":
			add(s.AutoRows(tracks(v)))
		case "acols":
			add(s.AutoColumns(tracks(v)))
		case "flow":
			add(s.AutoFlow(s.FlowColumn))
		case "cs":
			add(s.ColumnStart(int(f(v))))
		case "rs":
			add(s.RowStart(int(f(v))))
		case "csp":
			add(s.ColumnSpan(int(f(v))))
		case "rsp":
			add(s.RowSpan(int(f(v))))
		case "order":
			add(s.Order(int(f(v))))
		case "gx":
			add(s.GapX(f(v)))
		case "gy":
			add(s.GapY(f(v)))
		case "w":
			add(s.Width(length(v)))
		case "h":
			add(s.Height(length(v)))
		case "mw":
			add(s.MinWidth(length(v)))
		case "mh":
			add(s.MinHeight(length(v)))
		case "xw":
			add(s.MaxWidth(length(v)))
		case "xh":
			add(s.MaxHeight(length(v)))
		case "ar":
			add(s.AspectRatio(f(v)))
		case "grow":
			add(s.Grow(f(v)))
		case "shrink":
			add(s.Shrink(f(v)))
		case "basis":
			add(s.Basis(length(v)))
		case "p":
			p := v.([]any)
			add(s.Padding(f(p[0]), f(p[1]), f(p[2]), f(p[3])))
		case "m":
			p := v.([]any)
			add(s.Margin(margin(p[0]), margin(p[1]), margin(p[2]), margin(p[3])))
		case "bw":
			p := v.([]any)
			add(s.BorderWidth(f(p[0]), f(p[1]), f(p[2]), f(p[3])))
		case "bc":
			add(s.BorderColor(hex(v)))
		case "r":
			p := v.([]any)
			add(s.Radius(f(p[0]), f(p[1]), f(p[2]), f(p[3])))
		case "bg":
			add(s.Background(hex(v)))
		case "grad":
			g := v.(map[string]any)
			l := ui.LinearGradient{Angle: f(g["angle"])}
			for _, x := range g["st"].([]any) {
				l.Stops = append(l.Stops, ui.GradientStop{Color: hex(x.([]any)[0]), At: f(x.([]any)[1])})
			}
			add(ui.GradientFill(l))
		case "sh":
			var l []s.BoxShadow
			for _, x := range v.([]any) {
				p := x.([]any)
				l = append(l, s.BoxShadow{X: f(p[0]), Y: f(p[1]), Blur: f(p[2]), Spread: f(p[3]), Color: hex(p[4]), Inset: f(p[5]) == 1})
			}
			add(s.Shadow(l[0], l[1:]...))
		case "op":
			add(s.Opacity(f(v)))
		case "tn":
			add(transition(v.([]any))...)
		case "inv":
			add(s.Invisible(v.(bool)))
		case "tr":
			p := v.([]any)
			add(s.Translate(f(p[0]), f(p[1])))
			if f(p[2]) != 0 || f(p[3]) != 0 {
				add(s.TranslatePercent(f(p[2]), f(p[3])))
			}
		case "sc":
			add(s.Scale(f(v)))
		case "sy":
			add(s.ScaleY(f(v)))
		case "rot":
			add(s.Rotate(f(v)))
		case "pos":
			if v == "abs" {
				add(s.Position(s.Absolute))
			} else {
				add(s.Position(s.Sticky))
			}
		case "t":
			add(s.Top(length(v)))
		case "ri":
			add(s.Right(length(v)))
		case "b":
			add(s.Bottom(length(v)))
		case "l":
			add(s.Left(length(v)))
		case "z":
			add(s.ZIndex(int(min(max(f(v), -maxLayer), maxLayer))))
		case "ov":
			add(s.Overflow(map[any]s.OverflowMode{"y": s.Scroll, "x": s.ScrollX, "xy": s.ScrollBoth, "clip": s.Clip}[v]))
		case "cu":
			if c, ok := cursors[v]; ok {
				add(s.Cursor(c))
			}
		case "color":
			add(s.TextColor(hex(v)))
		case "fs":
			add(s.FontSize(f(v)))
		case "ff":
			add(s.Font(v.(string)))
		case "fw":
			add(s.FontWeight(s.Weight(f(v))))
		case "ft":
			add(s.FontFeatures(v.(string)))
		case "it":
			add(s.Italic(v.(bool)))
		case "ls":
			add(s.LetterSpacing(f(v)))
		case "lh":
			add(s.FixedLineHeight(f(v)))
		case "ta":
			add(s.TextAlign(align(v)))
		case "nw":
			add(s.NoWrap(v.(bool)))
		case "one":
			add(s.SingleLine(true))
		case "lines":
			add(s.MaxLines(int(f(v))))
		case "trim":
			add(s.TextBoxTrim(s.TrimBoth), s.TextBoxEdge(s.EdgeCap, s.EdgeAlphabetic))
		case "bal":
			add(s.Balance(true))
		case "td":
			add(s.Underline(v == "underline"), s.Strikethrough(v == "line-through"))
		case "caret":
			add(s.CaretColor(hex(v)))
		case "ph":
			add(s.PlaceholderColor(hex(v)))
		case "sh_":
			add(s.Hover(sub(v)...))
		case "sa":
			add(s.Pressed(sub(v)...))
		case "sf":
			add(s.Focused(sub(v)...))
		case "sv":
			add(s.FocusVisible(sub(v)...))
		case "sw":
			add(s.FocusWithin(sub(v)...))
		case "gh":
			add(s.GroupHover(sub(v)...))
		case "ga":
			add(s.GroupPressed(sub(v)...))
		case "gf":
			add(s.GroupFocusWithin(sub(v)...))
		}
	}
	return s.Of(a...)
}
