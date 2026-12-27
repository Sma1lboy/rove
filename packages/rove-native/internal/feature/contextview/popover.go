package contextview

import (
	"errors"
	"strconv"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/meter"
)

// topCosts is rove-web's TOP.
const topCosts = 5

// popover is rove-web's brief reading: the head and bar, what is fixed against
// the messages, the costliest items and the way to the panel.
func (p *chip) popover(r *feature.Registry) func(close func()) {
	sz := kit.Type(p.app)
	toasts := p.c
	return func(close func()) {
		folds := map[string]*ui.Signal[bool]{}
		pointed := ui.NewSignal("")
		ui.Dynamic(func() {
			m := p.meter()
			if m == nil {
				return
			}
			task := p.app.Selected.Get()
			rd := &reading{app: p.app, sz: sz, m: m, engine: engineName(p.app), folds: folds, pointed: pointed}
			open := func(item meter.CostItem) { p.openCost(r, toasts, task, item, close) }
			ui.ScrollView().Key("context-brief").Style(s.Width(s.Fill), s.MaxHeight(480), s.MinHeight(0)).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.NoShrink(true), s.Gap(12), s.Padding(12, 4)).Children(func() {
					rd.head()
					rd.bar()
					rd.brief(p.probed.Get() == task+"/"+p.tabID(), open)
				})
			})
		})
		all := ui.ButtonBase().Key("context-all").OnClick(func() {
			close()
			p.app.RightPanel.Set("context")
		})
		hovered := ui.NewSignal(false)
		ui.Column().Style(s.Width(s.Fill), s.NoShrink(true)).Children(func() {
			ui.Box().Style(s.Width(s.Fill), s.Height(1), s.Background(func() s.Color { return p.app.Palette.Get().Line }))
			all.Style(
				s.Direction(s.Horizontal), s.Width(s.Fill), s.Height(36), s.Padding(0, 12), s.Gap(8),
				s.Align(s.Center), s.Justify(s.Start), s.Cursor(s.CursorPointer),
				s.Background(func() s.Color {
					if hovered.Get() {
						return p.app.Palette.Get().Hover
					}
					return s.Transparent
				}),
			).OnHover(hovered.Set).Children(func() {
				ui.Text(func() string { return i18n.T("context.all") }).Style(
					s.Grow(1), s.FontSize(sz.Body), s.TextColor(func() s.Color { return p.app.Palette.Get().Ink }),
				)
				mark(func() {
					icons.Icon("chevron-right").Style(s.Width(12), s.Height(12), s.TextColor(func() s.Color { return p.app.Palette.Get().Subtle }))
				})
			})
		})
	}
}

// openCost opens a task's Markdown in the app and anything else on the computer.
func (p *chip) openCost(r *feature.Registry, toasts *ui.Context, taskID string, item meter.CostItem, close func()) {
	if item.Path == "" {
		return
	}
	close()
	for _, task := range p.app.Tasks.Peek() {
		if task.ID != taskID {
			continue
		}
		root := task.Workspace
		if root == "" {
			root = task.Repo
		}
		rel, under := strings.CutPrefix(item.Path, strings.TrimSuffix(root, "/")+"/")
		if under && strings.HasSuffix(item.Path, ".md") && r.OpenFile(p.app, taskID, rel) {
			return
		}
	}
	args := map[string]any{"taskId": taskID, "tabId": p.tabID(), "path": item.Path}
	kit.Go(p.app, 30*time.Second, "context.openFile", args, func(reply struct {
		Label string `json:"label"`
	}, err error) {
		var api *bridge.APIError
		switch {
		case errors.As(err, &api) && api.Code == "STALE_READING":
			kit.Toast(toasts, "error", i18n.Peek("context.stale"))
		case err != nil:
			kit.ToastError(toasts, err)
		default:
			name := item.Path[strings.LastIndexAny(item.Path, `/\`)+1:]
			kit.Toast(toasts, "", strings.NewReplacer("{name}", name, "{app}", reply.Label).Replace(i18n.Peek("context.opened")))
		}
	})
}

// fixedTokens is everything but the messages; false without a breakdown.
func fixedTokens(m *meter.Meter) (float64, bool) {
	if !meter.Detailed(m) {
		return 0, false
	}
	sum := 0.0
	for _, row := range m.Rows {
		if row.Share != nil && row.Key != "messages" {
			sum += row.Tokens
		}
	}
	return sum, true
}

func (r *reading) brief(probed bool, open func(meter.CostItem)) {
	fixed, ok := fixedTokens(r.m)
	if !ok {
		r.note(func() string {
			if probed {
				return strings.ReplaceAll(i18n.T("context.noParts"), "{engine}", r.engine())
			}
			return i18n.T("context.probing")
		})
		return
	}
	ui.Column().Style(s.Width(s.Fill)).Children(func() {
		r.total(func() string { return i18n.T("context.fixed") }, fixed)
		r.total(func() string { return i18n.T("context.part.messages") }, r.m.Used-fixed)
	})
	if costs := r.m.Costs[:min(len(r.m.Costs), topCosts)]; len(costs) > 0 {
		ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
			r.note(func() string { return i18n.T("context.top") })
			for _, cost := range costs {
				r.cost(cost, open)
			}
		})
	}
	r.note(func() string {
		key := "context.reported"
		if r.m.Estimated {
			key = "context.estimated"
		}
		return strings.ReplaceAll(i18n.T(key), "{engine}", r.engine())
	})
}

func mark(content func()) {
	ui.Box().Style(s.Width(14), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center)).Children(content)
}

func (r *reading) total(name func() string, tokens float64) {
	ui.Row().Style(s.Width(s.Fill), s.Height(24), s.Gap(8), s.Padding(0, 8), s.Align(s.Center)).Children(func() {
		r.text(name, r.sz.Body, r.ink).Style(s.Grow(1), s.MinWidth(0), s.SingleLine(true))
		r.text(func() string { return r.about() + kit.ContextTokens(max(0, tokens)) }, r.sz.Body, r.ink).
			Style(s.FontWeight(s.Semibold), s.NoShrink(true))
		r.share(tokens)
		mark(func() {})
	})
}

func (r *reading) share(tokens float64) {
	if r.m.Window == nil {
		return
	}
	window := *r.m.Window
	r.right(func() string { return kit.Percent(tokens / window * 100) }, r.sz.Meta, 6, r.subtle)
}

func costName(c meter.Cost) (name func() string, note func() string) {
	count := 0
	if c.Count != nil {
		count = *c.Count
	}
	counted := func(key string) func() string {
		return func() string { return strings.ReplaceAll(i18n.T(key), "{count}", strconv.Itoa(count)) }
	}
	switch c.Kind {
	case "skills", "agents":
		return counted("context.cost." + c.Kind), nil
	case "mcp":
		return kit.Fixed(c.Name), counted("context.cost.mcp")
	}
	cut := strings.LastIndexAny(c.Name, `/\`)
	if cut < 0 {
		return kit.Fixed(c.Name), nil
	}
	return kit.Fixed(c.Name[cut+1:]), kit.Fixed(c.Name[:cut])
}

// costRow is one line of the list; click is nil for a row that does nothing.
func (r *reading) costRow(key, tooltip string, left float32, click func(), cells func()) {
	hovered := ui.NewSignal(false)
	row := ui.ButtonBase().Key(key)
	row.Style(
		s.Direction(s.Horizontal), s.Width(s.Fill), s.Height(28), s.MinWidth(0), s.Gap(8),
		s.Padding(0, 8, 0, left), s.Radius(6), s.Align(s.Center), s.Justify(s.Start),
		s.Background(func() s.Color {
			if click != nil && hovered.Get() {
				return r.app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set)
	if click != nil {
		row.Style(s.Cursor(s.CursorPointer)).OnClick(click)
	}
	if tooltip != "" {
		row.Tooltip(tooltip)
	}
	row.Children(cells)
}

func (r *reading) icon(name string) {
	icons.Icon(name).Style(s.Width(12), s.Height(12), s.TextColor(r.subtle))
}

func (r *reading) cost(c meter.Cost, open func(meter.CostItem)) {
	id := c.Kind + ":" + c.Name
	name, note := costName(c)
	fold := r.folds[id]
	if fold == nil {
		fold = ui.NewSignal(false)
		r.folds[id] = fold
	}
	var click func()
	switch {
	case len(c.Items) > 0:
		click = func() { fold.Set(!fold.Peek()) }
	case c.Path != "":
		click = func() { open(c.CostItem) }
	}
	tooltip := c.Path
	if len(c.Items) > 0 {
		tooltip = ""
	}
	r.costRow("context-cost:"+id, tooltip, 8, click, func() {
		ui.Row().Style(s.Grow(1), s.MinWidth(0), s.Gap(8), s.Align(s.Baseline), s.Overflow(s.Clip)).Children(func() {
			r.text(name, r.sz.Body, r.ink).Style(s.SingleLine(true), s.NoShrink(true), s.MaxWidth(s.Percent(100)))
			if note != nil {
				r.text(note, r.sz.Meta, r.subtle).Style(s.SingleLine(true), s.Grow(1), s.MinWidth(0), s.Shrink(1))
			}
		})
		r.right(func() string { return r.about() + kit.ContextTokens(c.Tokens) }, r.sz.Meta, 7, r.ink)
		r.share(c.Tokens)
		mark(func() {
			switch {
			case len(c.Items) > 0:
				ui.Dynamic(func() {
					if fold.Get() {
						r.icon("chevron-down")
					} else {
						r.icon("chevron-right")
					}
				})
			case c.Path != "":
				r.icon("external-link")
			}
		})
	})
	if len(c.Items) == 0 {
		return
	}
	ui.Show(fold.Get, func() {
		ui.Column().Style(s.Width(s.Fill)).Children(func() {
			for _, item := range c.Items {
				var click func()
				if item.Path != "" {
					click = func() { open(item) }
				}
				r.costRow("context-cost-item:"+id+":"+item.Path+item.Name, item.Path, 20, click, func() {
					r.text(kit.Fixed(item.Name), r.sz.Body, r.muted).Style(s.Grow(1), s.MinWidth(0), s.SingleLine(true))
					r.right(func() string { return r.about() + kit.ContextTokens(item.Tokens) }, r.sz.Meta, 7, r.ink)
					mark(func() {
						if item.Path != "" {
							r.icon("external-link")
						}
					})
				})
			}
			total := len(c.Items)
			if c.Count != nil {
				total = *c.Count
			}
			if more := total - len(c.Items); more > 0 {
				ui.Box().Style(s.Width(s.Fill), s.Height(28), s.Padding(0, 8, 0, 20), s.Justify(s.Center)).Children(func() {
					r.text(func() string { return strings.ReplaceAll(i18n.T("context.more"), "{count}", strconv.Itoa(more)) }, r.sz.Meta, r.subtle)
				})
			}
		})
	}, func() {})
}
