package contextview

import (
	"math"
	"strconv"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/meter"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type reading struct {
	app    *state.App
	sz     theme.TypeScale
	m      *meter.Meter
	engine func() string
	// folds and pointed outlive a new reading of the same session.
	folds   map[string]*ui.Signal[bool]
	pointed *ui.Signal[string]
}

// engineName is the selected task's engine as rove-web names it.
func engineName(app *state.App) func() string {
	return func() string {
		id := app.Selected.Get()
		for _, task := range app.Tasks.Get() {
			if task.ID == id && task.Engine != nil {
				return task.Engine.Name
			}
		}
		return ""
	}
}

func body(app *state.App, p *controller) {
	sz := kit.Type(app)
	engine := engineName(app)
	ui.DynamicOn(func() string {
		l := p.load.Get()
		return l.session
	}, func(string) {
		// Per session: a session change starts folded and unhovered.
		folds := map[string]*ui.Signal[bool]{}
		pointed := ui.NewSignal("")
		ui.ScrollView().Key("context-panel").Style(
			s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		).Children(func() {
			ui.Dynamic(func() {
				if app.Selected.Get() == "" {
					return
				}
				l := p.load.Get()
				r := &reading{app: app, sz: sz, m: l.meter, engine: engine, folds: folds, pointed: pointed}
				switch {
				case l.phase == loading && l.meter != nil:
					r.view(nil, true)
				case l.phase == loading:
					skeleton(app)
				case l.phase == failed:
					empty(app, sz, func() string {
						return strings.ReplaceAll(i18n.T("context.failed"), "{error}", l.err)
					})
				case l.meter == nil:
					empty(app, sz, func() string { return i18n.T("context.none") })
				default:
					r.view(p.probing, false)
				}
			})
		})
	})
}

func empty(app *state.App, sz theme.TypeScale, text func() string) {
	ui.Box().Style(s.Width(s.Fill), s.Padding(12, 8)).Children(func() {
		ui.Text(text).Style(
			s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	})
}

// skeleton pulses only while a reading can still arrive.
func skeleton(app *state.App) {
	const height = 20 + 12 + 10 + 12 + 6*28
	var since time.Time
	ui.Box().Style(s.Width(s.Fill), s.Height(height+24), s.NoShrink(true), s.Padding(12, 8)).
		Label(func() string { return i18n.T("context.loading") }).
		Children(func() {
			box := ui.Box().Style(s.Width(s.Fill), s.Height(height))
			box.Draw(func(p *ui.Painter, rect ui.Rect) {
				if since.IsZero() {
					since = p.Now()
				}
				age := p.Now().Sub(since)
				waiting := app.Conn.Peek().Status == state.Open
				if wait := 300*time.Millisecond - age; wait > 0 {
					p.RepaintAfter(wait)
					return
				}
				alpha := 1.0
				if waiting && !p.ReduceMotion() {
					alpha = 0.65 + 0.35*math.Cos(2*math.Pi*age.Seconds()/1.6)
					p.RepaintAfter(33 * time.Millisecond)
				}
				color := app.Palette.Peek().Hover.Alpha(float32(alpha))
				bar := func(y, w, h, radius float32) {
					p.Fill(ui.Rect{X: rect.X, Y: rect.Y + y, W: w, H: h}, color, radius)
				}
				widths := [3]float32{0.6, 0.4, 0.5}
				bar(4, rect.W*widths[0], 12, 6)
				bar(32, rect.W, 10, 5)
				for i := range 6 {
					bar(float32(54+i*28+8), rect.W*widths[i%3], 12, 6)
				}
			})
		})
}

func (r *reading) ink() s.Color    { return r.app.Palette.Get().Ink }
func (r *reading) muted() s.Color  { return r.app.Palette.Get().Muted }
func (r *reading) subtle() s.Color { return r.app.Palette.Get().Subtle }

func (r *reading) text(v func() string, size func() float32, color func() s.Color) ui.Element {
	return ui.Text(v).Style(
		s.FontSize(size), s.LineHeight(theme.BodyLineHeight), s.FontFeatures("tnum"), s.TextColor(color),
	)
}

func (r *reading) note(v func() string) {
	ui.Box().Style(s.Width(s.Fill), s.Padding(0, 8), s.NoShrink(true)).Children(func() {
		r.text(v, r.sz.Meta, r.subtle)
	})
}

// colour is nil for rows that hold no share of the bar.
func (r *reading) colour(row meter.Row) func() s.Color {
	if row.Share == nil {
		return nil
	}
	return func() s.Color {
		p := r.app.Palette.Get()
		switch row.Key {
		case "system", "system_prompt":
			return p.Info
		case "system_tools":
			return p.Success
		case "mcp_tools", "mcp_instructions":
			return p.Warning
		case "custom_agents":
			return p.Ink
		case "memory_files":
			return p.Merged
		case "skills":
			return p.Muted
		case "messages", "used":
			return p.Accent
		}
		n := 0
		for _, other := range r.m.Rows {
			if other.Key == row.Key {
				break
			}
			if other.Share != nil {
				n++
			}
		}
		return [...]s.Color{p.Info, p.Success, p.Warning, p.Merged}[n%4]
	}
}

func label(row meter.Row) string {
	key := "context.part." + row.Key
	if i18n.Has(i18n.Current(), key) {
		return i18n.T(key)
	}
	if row.Label != "" {
		return row.Label
	}
	return row.Key
}

func (r *reading) used() string {
	if r.m.Approximate {
		return "~" + kit.ContextTokens(r.m.Used)
	}
	return kit.ContextTokens(r.m.Used)
}

func (r *reading) about() string {
	if r.m.Estimated {
		return "~"
	}
	return ""
}

func (r *reading) shared() int {
	n := 0
	for _, row := range r.m.Rows {
		if row.Share != nil {
			n++
		}
	}
	return n
}

func (r *reading) hover(key string) func(bool) {
	return func(in bool) {
		if in {
			r.pointed.Set(key)
		} else if r.pointed.Peek() == key {
			r.pointed.Set("")
		}
	}
}

// view draws the reading; probing is nil for the stale placeholder.
func (r *reading) view(probing *ui.Signal[bool], stale bool) {
	col := ui.Column().Style(s.Width(s.Fill), s.NoShrink(true), s.Gap(12), s.Padding(12, 0))
	if stale {
		col.Style(s.Opacity(0.5), s.Blur(1.5))
	}
	col.Children(func() {
		r.head()
		r.bar()
		ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
			for i := range r.m.Rows {
				r.row(i)
			}
		})
		if meter.Detailed(r.m) {
			r.note(func() string {
				key := "context.reported"
				if r.m.Estimated {
					key = "context.estimated"
				}
				return strings.ReplaceAll(i18n.T(key), "{engine}", r.engine())
			})
		}
		if probing != nil && r.shared() < 2 {
			ui.Show(probing.Get, func() {
				r.note(func() string { return i18n.T("context.probing") })
			}, func() {})
		}
	})
}

func (r *reading) head() {
	ui.Row().Style(
		s.Width(s.Fill), s.Padding(0, 8), s.Gap(12), s.Align(s.Baseline), s.Justify(s.SpaceBetween),
	).Children(func() {
		r.text(func() string {
			if r.m.Percent == nil {
				return strings.ReplaceAll(i18n.T("context.usedTokens"), "{tokens}", r.used())
			}
			return strings.ReplaceAll(i18n.T("context.used"), "{percent}", kit.Percent(*r.m.Percent))
		}, r.sz.Display, r.ink).Style(s.FontWeight(s.Semibold))
		if r.m.Window != nil {
			r.text(func() string { return r.used() + " / " + kit.ContextTokens(*r.m.Window) }, r.sz.Meta, r.muted)
		}
	})
}

func (r *reading) bar() {
	percent := 100.0
	if r.m.Percent != nil {
		percent = math.Round(*r.m.Percent)
	}
	ui.Box().Style(s.Width(s.Fill), s.Padding(0, 8), s.NoShrink(true)).Children(func() {
		ui.Row().Style(
			s.Width(s.Fill), s.Height(10), s.Gap(2), s.Radius(999), s.Overflow(s.Clip),
			s.Background(func() s.Color { return r.app.Palette.Get().Inset }),
		).Label(strconv.Itoa(int(percent)) + "%").Children(func() {
			// A total with no shared row still fills to its percent.
			if r.shared() == 0 && r.m.Percent != nil {
				ui.Box().Key("context-seg:used").Style(
					s.Width(s.Percent(float32(meter.Share(r.m)))), s.MinWidth(2), s.Height(s.Fill), s.NoShrink(true),
					s.Background(func() s.Color { return r.app.Palette.Get().Accent }),
				)
			}
			for _, row := range r.m.Rows {
				color := r.colour(row)
				if color == nil {
					continue
				}
				ui.Box().Key("context-seg:"+row.Key).Style(
					s.Width(s.Percent(float32(*row.Share))), s.MinWidth(2), s.Height(s.Fill), s.NoShrink(true),
					s.Background(color),
					s.Opacity(func() float32 {
						lit := r.pointed.Get()
						if lit != "" && lit != row.Key && r.hasShare(lit) {
							return 0.35
						}
						return 1
					}),
				).Tooltip(func() string { return label(row) }).OnHover(r.hover(row.Key))
			}
		})
	})
}

func (r *reading) hasShare(key string) bool {
	for _, row := range r.m.Rows {
		if row.Key == key {
			return row.Share != nil
		}
	}
	return false
}

func (r *reading) rowStyle(el ui.Element, height float32, left float32, lit func() bool) ui.Element {
	hovered := ui.NewSignal(false)
	return el.Style(
		s.Direction(s.Horizontal), s.Width(s.Fill), s.Height(height), s.MinWidth(0), s.Gap(8), s.Align(s.Center),
		s.Padding(0, 8, 0, left), s.Radius(6),
		s.Background(func() s.Color {
			if hovered.Get() || lit() {
				return r.app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set)
}

// right is a fixed-width, right-aligned number column.
func (r *reading) right(v func() string, size func() float32, chars float32, color func() s.Color) {
	ui.Box().Style(
		s.Width(func() float32 { return size() * 0.62 * chars }), s.NoShrink(true), s.Justify(s.End),
		s.Direction(s.Horizontal),
	).Children(func() {
		r.text(v, size, color).Style(s.SingleLine(true))
	})
}

func (r *reading) row(i int) {
	row := r.m.Rows[i]
	color := r.colour(row)
	opens := row.Share == nil
	if row.Deferred {
		opens = i == 0 || !r.m.Rows[i-1].Deferred
	}
	var open *ui.Signal[bool]
	if row.Items != nil {
		if open = r.folds[row.Key]; open == nil {
			open = ui.NewSignal(false)
			r.folds[row.Key] = open
		}
	}
	lit := func() bool {
		return (color != nil && r.pointed.Get() == row.Key) || (open != nil && open.Get())
	}
	ui.Column().Key("context-row:"+row.Key).Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
		if opens {
			ui.Box().Style(s.Width(s.Fill), s.Padding(8, 8, 0, 8)).Children(func() {
				ui.Box().Style(s.Width(s.Fill), s.Height(1), s.Background(func() s.Color { return r.app.Palette.Get().Line }))
			})
		}
		cells := func() {
			r.swatch(color)
			ui.Row().Style(s.Grow(1), s.MinWidth(0), s.Gap(4), s.Align(s.Center)).Children(func() {
				r.text(func() string { return label(row) }, r.sz.Body, r.ink).
					Style(s.SingleLine(true), s.MinWidth(0), s.Shrink(1)).TooltipTruncated()
				if open != nil {
					ui.Dynamic(func() {
						name := "chevron-right"
						if open.Get() {
							name = "chevron-down"
						}
						icons.Icon(name).Style(s.Width(12), s.Height(12), s.NoShrink(true), s.TextColor(r.subtle))
					})
				}
			})
			r.right(func() string {
				if r.m.Estimated && row.Key != "free" {
					return "~" + kit.ContextTokens(row.Tokens)
				}
				return kit.ContextTokens(row.Tokens)
			}, r.sz.Meta, 7, r.ink)
			r.right(func() string {
				if row.Deferred {
					return "—"
				}
				if r.shared() == 0 {
					return ""
				}
				base := r.m.Used
				if r.m.Window != nil {
					base = *r.m.Window
				}
				return kit.Percent(row.Tokens / base * 100)
			}, r.sz.Meta, 6, r.subtle)
		}
		point := r.hover(row.Key)
		if color == nil {
			point = func(bool) {}
		}
		ui.Column().Style(s.Width(s.Fill)).OnHover(point).Children(func() {
			if open == nil {
				r.rowStyle(ui.Box(), 28, 8, lit).Children(cells)
				return
			}
			btn := r.rowStyle(ui.ButtonBase().Key("context-fold:"+row.Key), 28, 8, lit).Style(s.Cursor(s.CursorPointer), s.Justify(s.Start)).
				Expanded(open.Get).OnClick(func() { open.Set(!open.Peek()) }).OnFocus(point)
			btn.Children(cells)
			ui.Show(open.Get, func() { r.items(row) }, func() {})
		})
	})
}

func (r *reading) swatch(color func() s.Color) {
	ui.Box().Style(s.Width(9), s.Height(9), s.NoShrink(true), s.TextColor(func() s.Color {
		if color != nil {
			return color()
		}
		return r.app.Palette.Get().Line
	})).Draw(func(p *ui.Painter, rect ui.Rect) {
		pal := r.app.Palette.Peek()
		tone := pal.Line
		if color != nil {
			tone = color()
		}
		for i := range 4 {
			p.Fill(ui.Rect{X: rect.X + float32(i%2)*5, Y: rect.Y + float32(i/2)*5, W: 4, H: 4}, tone, 0)
		}
	})
}

func (r *reading) items(row meter.Row) {
	listed := 0.0
	for _, item := range row.Items {
		listed += item.Tokens
		r.item(item.Name, func() string { return item.Name }, item.Tokens)
	}
	count := len(row.Items)
	if row.ItemCount != nil {
		count = *row.ItemCount
	}
	if more := count - len(row.Items); more > 0 {
		text := func() string { return strings.ReplaceAll(i18n.T("context.more"), "{count}", strconv.Itoa(more)) }
		r.item("", text, row.Tokens-listed)
	}
}

// item is one line of a fold; path is empty for the "+N more" line, whose
// text follows the locale.
func (r *reading) item(path string, name func() string, tokens float64) {
	cut := strings.LastIndex(path, "/") + 1
	mono := func(v func() string, color func() s.Color) ui.Element {
		return r.text(v, r.sz.Mono, color).Style(s.Font(theme.MonoFont), s.SingleLine(true))
	}
	row := r.rowStyle(ui.Box(), 24, 23, func() bool { return false })
	if path != "" {
		row.Tooltip(path)
	}
	row.Children(func() {
		ui.Row().Style(s.Grow(1), s.MinWidth(0), s.Overflow(s.Clip)).Children(func() {
			if cut == 0 {
				mono(name, r.subtle).Style(s.MinWidth(0), s.Shrink(1))
				return
			}
			mono(func() string { return path[:cut] }, r.subtle).Style(s.MinWidth(0), s.Shrink(1))
			mono(func() string { return path[cut:] }, r.muted).Style(s.NoShrink(true))
		})
		r.right(func() string { return r.about() + kit.ContextTokens(math.Max(0, tokens)) }, r.sz.Mono, 7, r.muted)
		ui.Box().Style(s.Width(func() float32 { return r.sz.Mono() * 0.62 * 6 }), s.NoShrink(true))
	})
}
