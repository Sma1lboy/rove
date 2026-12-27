package rich

import (
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

// cardState is what the owner did to a card. It outlives the row, so a sent
// draft does not offer to send again after scrolling away and back.
type cardState struct {
	table, pick, all *ui.Signal[int]
	// sent is "", "sending", "asked", "failed", "shared" or "declined".
	sent  *ui.Signal[string]
	asked *ui.Signal[string]
	body  string // the closed source of a card in the reply being written
}

// stateFor finds the state of the card at this line. A reply being written has
// no message key yet, so its closed cards are matched by their source: the
// finished message takes the state over, and the next reply starts clean.
func (v *View) stateFor(turn Turn, b *markdown.CodeBlockView) *cardState {
	at := turn.TaskID + "\x00" + turn.TabID + "\x00"
	key := at + turn.Key + "\x00" + strconv.Itoa(b.SourceLine())
	body, open := b.Code(), b.Open()
	st := v.cards[key]
	if turn.Key == liveKey {
		if st == nil || !open && st.body != "" && st.body != body {
			st = newCardState()
			v.cards[key] = st
		}
		if !open {
			st.body = body
		}
		return st
	}
	if st == nil {
		for k, one := range v.cards {
			if one.body == body && strings.HasPrefix(k, at+liveKey+"\x00") {
				st = one
				delete(v.cards, k)
				break
			}
		}
		if st == nil {
			st = newCardState()
		}
		v.cards[key] = st
	}
	return st
}

func newCardState() *cardState {
	return &cardState{table: ui.NewSignal(0), pick: ui.NewSignal(0), all: ui.NewSignal(0), sent: ui.NewSignal(""), asked: ui.NewSignal("")}
}

func (v *View) card(turn Turn, b *markdown.CodeBlockView, kind string) {
	if kind == "widget" {
		v.widgetCard(turn, b)
		return
	}
	// A card being written is redrawn as each token lands; what the owner
	// picked lives in st.
	ui.Dynamic(func() {
		body, open := b.Code(), b.Open()
		st := v.stateFor(turn, b)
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
		return fill("chatrich.cardBad", "why", fill("chatrich.why."+why, "field", field))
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

// segmented is kit's control over a numbered pick.
func (v *View) segmented(key string, selected *ui.Signal[int], labels []string) {
	picks := make([]kit.Pick, len(labels))
	for i, text := range labels {
		picks[i] = kit.Pick{Value: strconv.Itoa(i), Label: kit.Fixed(text)}
	}
	ui.Column().Style(s.Align(s.Start), s.MaxWidth(s.Fill)).Children(func() {
		ui.Dynamic(func() {
			kit.Segmented(v.env.App, key, strconv.Itoa(selected.Get()), picks, func(value string) {
				at, _ := strconv.Atoi(value)
				selected.Set(at)
			})
		})
	})
}
