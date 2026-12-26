package rich

import (
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/i18n"
)

// cardState is what the owner did to a card. It outlives the row, so a sent
// draft does not offer to send again after scrolling away and back.
type cardState struct {
	table, pick, all *ui.Signal[int]
	// sent is "", "sending", "asked", "failed", "shared" or "declined".
	sent  *ui.Signal[string]
	asked *ui.Signal[string]
}

func (v *View) state(key string) *cardState {
	st := v.cards[key]
	if st == nil {
		st = &cardState{ui.NewSignal(0), ui.NewSignal(0), ui.NewSignal(0), ui.NewSignal(""), ui.NewSignal("")}
		v.cards[key] = st
	}
	return st
}

func (v *View) card(turn Turn, b *markdown.CodeBlockView, kind string) {
	st := v.state(turn.TaskID + "\x00" + turn.TabID + "\x00" + turn.Key + "\x00" + strconv.Itoa(b.SourceLine()))
	if kind == "widget" {
		v.widgetCard(turn, st, b)
		return
	}
	// A card being written is redrawn as each token lands; what the owner
	// picked lives in st.
	ui.Dynamic(func() {
		body, open := b.Code(), b.Open()
		o, ok := cardJSON(body, open)
		if !ok {
			o = nil
		}
		drawn := false
		switch kind {
		case "chart":
			var d *chartData
			if o != nil {
				d = readChart(o)
			}
			if drawn = d != nil || open; drawn {
				v.chartCard(st, d, open)
			}
		case "steps":
			var d *stepsData
			if o != nil {
				d = readSteps(o)
			}
			if drawn = d != nil || open; drawn {
				v.stepsCard(st, d, open)
			}
		case "draft":
			var d *draftData
			if o != nil {
				d = readDraft(o)
			}
			if drawn = d != nil || open; drawn {
				v.draftCard(turn, st, d, open)
			}
		case "diagram":
			var d *diagramData
			if o != nil {
				d = readDiagram(o)
			}
			if drawn = d != nil || open; drawn {
				v.diagramCard(d, open)
			}
		case "location":
			if drawn = o != nil || open; drawn {
				v.locationCard(turn, st, str(o.get("reason")), open)
			}
		}
		if !drawn {
			v.badCard(kind, body)
		}
	})
}

func (v *View) badCard(kind, body string) {
	v.pre(func() string { return strings.TrimSuffix(body, "\n") })
	why, field := problem(kind, body)
	v.note(func() string {
		return fill("rich.cardBad", "why", fill("rich.why."+why, "field", field))
	})
}

// fill reads a string and puts a value where {name} is.
func fill(key string, pairs ...string) string {
	out := i18n.T(key)
	for i := 0; i+1 < len(pairs); i += 2 {
		out = strings.ReplaceAll(out, "{"+pairs[i]+"}", pairs[i+1])
	}
	return out
}

func (v *View) frame(key string, children func()) {
	ui.Column().Key("chat-card:"+key).Style(
		s.Width(s.Fill), s.MinWidth(0), s.Padding(16), s.Gap(8), s.Radius(12),
		s.Background(v.color(inset)), s.BorderWidth(1), s.BorderColor(v.color(line)),
	).Children(children)
}

// head is the card's title, or a bar while the title is still coming.
func (v *View) head(title, unit string, live bool, fallback string, side func()) {
	sz := v.size()
	ui.Row().Style(s.Width(s.Fill), s.MinHeight(28), s.Gap(8), s.Justify(s.SpaceBetween), s.Align(s.Center), s.Wrap(true)).Children(func() {
		ui.Row().Style(s.Grow(1), s.Shrink(1), s.Gap(8), s.Align(s.Baseline)).Children(func() {
			if title == "" && live {
				ui.Box().Style(s.Width(128), s.Height(12), s.Radius(4), s.Background(v.color(line)))
				return
			}
			ui.Text(func() string {
				if title == "" && fallback != "" {
					return i18n.T(fallback)
				}
				return title
			}).Style(s.Shrink(1), s.MaxLines(2), s.FontSize(sz.Title), s.FontWeight(s.Semibold), s.TextColor(v.color(ink)))
			if unit != "" {
				ui.Text(unit).Style(s.NoShrink(true), s.FontSize(sz.Meta), s.TextColor(v.color(subtle)))
			}
		})
		if side != nil {
			side()
		}
	})
}

func (v *View) note(text func() string) {
	ui.Text(text).Style(s.FontSize(v.size().Meta), s.Wrap(true), s.TextColor(v.color(subtle)))
}

func (v *View) failure(text func() string) {
	ui.Text(text).Style(s.FontSize(v.size().Meta), s.TextColor(v.color(errorColor)))
}

type buttonProps struct {
	key      string
	label    func() string
	primary  bool
	disabled bool
	onClick  func()
}

func (v *View) button(p buttonProps) ui.Element {
	hovered := ui.NewSignal(false)
	b := ui.Button(p.label).Key(p.key).Disabled(p.disabled).OnHover(hovered.Set).OnClick(p.onClick).Style(
		s.Height(28), s.Padding(0, 12), s.Radius(8), s.NoShrink(true),
		s.FontSize(v.size().Meta), s.FontWeight(s.Medium), s.BorderWidth(1),
		s.Background(func() s.Color {
			pal := v.pal()
			over := hovered.Get() && !p.disabled
			switch {
			case p.primary && over:
				return pal.Accent.Mix(pal.Ink, 0.12)
			case p.primary:
				return pal.Accent
			case over:
				return pal.Menu
			}
			return pal.Inset
		}),
		s.BorderColor(func() s.Color {
			if p.primary {
				return s.Transparent
			}
			return v.pal().Line
		}),
		s.TextColor(func() s.Color {
			if p.primary {
				return v.pal().Paper
			}
			return v.pal().Ink
		}),
	)
	if p.disabled {
		b.Style(s.Opacity(0.5))
	}
	return b
}

// segmented is rove-ui's Segmented: a track with the pick raised in it.
func (v *View) segmented(key, label string, selected *ui.Signal[int], picks []string) {
	sz := v.size()
	parts := ui.SegmentedBase(selected)
	parts.Group.Label(func() string { return i18n.T(label) }).Style(
		s.Gap(2), s.Wrap(true), s.Padding(2), s.Radius(12), s.BorderWidth(1), s.NoShrink(true), s.AlignSelf(s.Start),
		s.Background(v.color(inset)), s.BorderColor(v.color(line)),
	)
	parts.Group.Children(func() {
		for i, pick := range picks {
			index := i
			on := func() bool { return selected.Get() == index }
			parts.Segment().Key(key+":"+strconv.Itoa(i)).Label(pick).Style(
				s.MinHeight(24), s.Padding(4, 12), s.Radius(8), s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
				s.Background(func() s.Color {
					if on() {
						return v.pal().Menu
					}
					return s.Transparent
				}),
			).Children(func() {
				ui.Text(pick).Style(s.SingleLine(true), s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.TextColor(func() s.Color {
					if on() {
						return v.pal().Ink
					}
					return v.pal().Subtle
				}))
			})
		}
	})
}
