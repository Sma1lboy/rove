package rich

import (
	"math"
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/theme"
)

const labelGap, axisWidth, labelMax = 8, 40, 80

func seriesColor(p theme.Palette, i int) s.Color {
	return []s.Color{p.Accent, p.Info, p.Success, p.Warning, p.Merged, p.Error}[i%6]
}

func niceStep(raw float64) float64 {
	pow := math.Pow(10, math.Floor(math.Log10(raw)))
	f := raw / pow
	switch {
	case f <= 1:
		return pow
	case f <= 2:
		return 2 * pow
	case f <= 5:
		return 5 * pow
	}
	return 10 * pow
}

func chartScale(c *chartData) (lo, hi float64, ticks []float64) {
	for _, r := range c.rows {
		for _, v := range r.values {
			if v != nil {
				lo, hi = math.Min(lo, *v), math.Max(hi, *v)
			}
		}
	}
	span := hi - lo
	if span == 0 {
		span = 1
	}
	step := niceStep(span / 4)
	lo = math.Floor(lo/step) * step
	hi = math.Max(math.Ceil(hi/step)*step, lo+step)
	for v := lo; v <= hi+step/2 && len(ticks) < 16; v += step {
		ticks = append(ticks, v)
	}
	return lo, hi, ticks
}

// exact groups thousands and keeps at most four decimals, as en-US does.
func exact(v float64) string {
	out := strconv.FormatFloat(v, 'f', 4, 64)
	whole, frac, _ := strings.Cut(strings.TrimRight(out, "0"), ".")
	sign := ""
	if strings.HasPrefix(whole, "-") {
		sign, whole = "-", whole[1:]
	}
	for i := len(whole) - 3; i > 0; i -= 3 {
		whole = whole[:i] + "," + whole[i:]
	}
	if frac != "" {
		whole += "." + frac
	}
	return sign + whole
}

func compact(v float64) string {
	for _, unit := range []struct {
		at   float64
		name string
	}{{1e12, "T"}, {1e9, "B"}, {1e6, "M"}, {1e3, "K"}} {
		if math.Abs(v) >= unit.at {
			return exact(math.Round(v/unit.at*100)/100) + unit.name
		}
	}
	return exact(math.Round(v*100) / 100)
}

func rowText(c *chartData, r chartRow) string {
	parts := []string{r.x}
	for i, name := range c.series {
		if v := r.values[i]; v != nil {
			text := name + " " + exact(*v)
			if c.unit != "" {
				text += " " + c.unit
			}
			parts = append(parts, text)
		}
	}
	return strings.Join(parts, " · ")
}

func (v *View) chartCard(st *cardState, c *chartData, live bool) {
	v.frame("chart", func() {
		title := ""
		if c != nil {
			title = c.title
			if c.unit != "" && title != "" {
				title += "  " + c.unit
			}
		}
		v.head(title, live, "", func() {
			v.segmented("chat-card-view", "rich.cardView", st.table, []string{i18n.T("rich.cardChart"), i18n.T("rich.cardTable")})
		})
		ui.Column().Style(s.Width(s.Fill), s.Height(224)).Children(func() {
			if c == nil {
				return
			}
			ui.DynamicOn(st.table.Get, func(view int) {
				if view == 0 {
					v.plot(c)
				} else {
					v.dataTable(c)
				}
			})
		})
		if c == nil {
			return
		}
		if c.moreRows+c.moreSeries > 0 {
			v.note(func() string {
				var parts []string
				if c.moreRows > 0 {
					parts = append(parts, fill("rich.cardMoreRows", "n", strconv.Itoa(c.moreRows)))
				}
				if c.moreSeries > 0 {
					parts = append(parts, fill("rich.cardMoreSeries", "n", strconv.Itoa(c.moreSeries)))
				}
				return strings.Join(parts, " · ")
			})
		}
		v.legend(c)
	})
}

func (v *View) legend(c *chartData) {
	sz := v.size()
	ui.Row().Style(s.Width(s.Fill), s.MinHeight(16), s.GapY(4), s.GapX(12), s.Wrap(true)).Children(func() {
		for i, name := range c.series {
			ui.Row().Style(s.Gap(4), s.Align(s.Center), s.MinWidth(0)).Children(func() {
				ui.Box().Style(s.Width(8), s.Height(8), s.Radius(4), s.NoShrink(true),
					s.Background(v.color(func(p theme.Palette) s.Color { return seriesColor(p, i) })))
				ui.Text(name).Style(s.FontSize(sz.Meta), s.SingleLine(true), s.TextColor(v.color(muted)))
				if last := c.rows[len(c.rows)-1].values[i]; !c.bar && last != nil {
					ui.Text(exact(*last)).Style(s.FontSize(sz.Meta), s.TextColor(v.color(ink)))
				}
			})
		}
	})
}

func (v *View) plot(c *chartData) {
	lo, hi, ticks := chartScale(c)
	sz := v.size()
	chart := ui.Box().Style(s.Width(s.Fill), s.Height(224)).Role(ui.RoleImage).Label(func() string {
		if c.title != "" {
			return c.title
		}
		return i18n.T("rich.cardChart")
	})
	chart.Draw(func(p *ui.Painter, r ui.Rect) {
		pal := v.env.App.Palette.Peek()
		style := s.Of(s.FontSize(sz.Meta()), s.SingleLine(true))
		plot := ui.Rect{X: r.X + axisWidth + 8, Y: r.Y, W: r.W - axisWidth - 8, H: r.H - 16 - 8}
		y := func(val float64) float32 { return plot.Y + plot.H - float32((val-lo)/(hi-lo))*plot.H }
		for _, tick := range ticks {
			color := pal.Line
			if tick == 0 {
				color = pal.LineActive
			}
			p.Fill(ui.Rect{X: plot.X, Y: y(tick), W: plot.W, H: 1}, color, 0)
			text := ui.ShapeText(compact(tick), style, 0)
			p.Text(text, r.X+axisWidth-text.Width, y(tick)-text.Height/2, pal.Subtle)
		}
		n := len(c.rows)
		band := plot.W / float32(n)
		for si := range c.series {
			color := seriesColor(pal, si)
			var points [][2]float32
			for i, row := range c.rows {
				val := row.values[si]
				if val == nil {
					continue
				}
				if c.bar {
					w := band * 0.7 / float32(len(c.series))
					top, bottom := y(math.Max(*val, 0)), y(math.Min(*val, 0))
					p.Fill(ui.Rect{X: plot.X + float32(i)*band + band*0.15 + float32(si)*w, Y: top, W: w, H: bottom - top}, color, 0)
					continue
				}
				points = append(points, [2]float32{plot.X + (float32(i)+0.5)*band, y(*val)})
			}
			if len(points) > 1 {
				p.StrokePolyline(points, 2, color)
			} else if len(points) == 1 {
				p.Fill(ui.Rect{X: points[0][0] - 1, Y: points[0][1] - 1, W: 2, H: 2}, color, 1)
			}
		}
		// Labels are thinned so none overlap, keeping the first and last.
		widest := float32(0)
		for _, row := range c.rows {
			widest = max(widest, min(labelMax, ui.ShapeText(row.x, style, 0).Width))
		}
		if widest == 0 {
			return
		}
		at := func(i int) float32 {
			return max(widest/2, min(plot.W-widest/2, (float32(i)+0.5)*band))
		}
		need := widest + labelGap
		step := max(1, int(math.Ceil(float64(need*float32(n)/plot.W))))
		picks := []int{0}
		clear := func(i int) bool { return at(i)-at(picks[len(picks)-1]) >= need }
		for i := step; i < n-1; i += step {
			if clear(i) && at(n-1)-at(i) >= need {
				picks = append(picks, i)
			}
		}
		if n > 1 && clear(n-1) {
			picks = append(picks, n-1)
		}
		for _, i := range picks {
			text := ui.ShapeText(c.rows[i].x, s.Of(style, s.MaxWidth(labelMax)), labelMax)
			p.Text(text, plot.X+at(i)-text.Width/2, plot.Y+plot.H+10, pal.Subtle)
		}
	})
	chart.Children(func() {
		ui.Row().Style(s.Position(s.Absolute), s.Insets(0, 0, 24, axisWidth+8), s.Align(s.Stretch)).Children(func() {
			for _, row := range c.rows {
				hovered := ui.NewSignal(false)
				ui.Box().Style(s.Grow(1), s.Width(0), s.MinWidth(0), s.Background(func() s.Color {
					if hovered.Get() {
						return v.pal().Ink.Alpha(0.06)
					}
					return s.Transparent
				})).OnHover(hovered.Set).Tooltip(rowText(c, row))
			}
		})
	})
}

func (v *View) dataTable(c *chartData) {
	sz := v.size()
	ui.Column().Style(s.Width(s.Fill), s.Height(224), s.Overflow(s.Scroll), s.Align(s.Start)).Children(func() {
		line1 := func(cells []string, header bool) {
			ui.Row().Role(ui.RoleRow).Style(s.NoShrink(true)).Children(func() {
				for _, cell := range cells {
					box := ui.Box().Role(ui.RoleCell).Style(s.Width(112), s.NoShrink(true), s.Padding(4, 8), s.BorderWidth(0, 1, 1, 0), s.BorderColor(v.color(line)))
					if header {
						box.Style(s.Background(v.color(inset)))
					}
					box.Children(func() {
						text := ui.Text(cell).Selectable().Style(s.FontSize(sz.Meta), s.SingleLine(true), s.TextColor(v.color(ink)))
						if header {
							text.Style(s.FontWeight(s.Semibold))
						}
					})
				}
			})
		}
		line1(append([]string{c.x}, c.series...), true)
		for _, row := range c.rows {
			cells := []string{row.x}
			for _, val := range row.values {
				if val == nil {
					cells = append(cells, "")
				} else {
					cells = append(cells, exact(*val))
				}
			}
			line1(cells, false)
		}
	})
}
