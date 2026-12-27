package bots

import (
	"context"
	"regexp"
	"slices"
	"strings"
	"time"

	"rove-native/internal/avatar"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

type pnAnswer struct {
	option string
	text   string
	gate   Gate
}

type pnChosen struct{ gate, key string }

type pnGateBot struct {
	answered map[string]pnAnswer
	at       map[string]string
	last     map[string]string
	sending  map[string]*Gate
	chosen   map[string]pnChosen
	picked   map[string]avatar.Look
	editing  string
	seen     []string
}

func (g *pnGateBot) init() {
	if g.answered == nil {
		g.answered = map[string]pnAnswer{}
		g.at = map[string]string{}
		g.last = map[string]string{}
		g.sending = map[string]*Gate{}
		g.chosen = map[string]pnChosen{}
		g.picked = map[string]avatar.Look{}
	}
}

type pnSteps struct {
	group   string
	steps   []Gate
	current Gate
	done    bool
	sending bool
	chosen  string
	skips   []string
}

func pnGroupKey(g Gate) string {
	if g.Group != "" {
		return g.Group
	}
	return g.ID
}

func pnGateOrder(a, b Gate) int {
	if c := strings.Compare(a.CreatedAt, b.CreatedAt); c != 0 {
		return c
	}
	if len(a.ID) != len(b.ID) {
		return len(a.ID) - len(b.ID)
	}
	return strings.Compare(a.ID, b.ID)
}

func (p *panelState) botGates(id string) []Gate {
	bot, ok := p.botTask(id)
	if !ok {
		return nil
	}
	pl := p.m.Payload.Peek()
	out := openAsks(bot, pl.Tasks, pl.Gates)
	return slices.DeleteFunc(out, func(g Gate) bool { return p.skipped[g.ID] })
}

func (p *panelState) gateSteps(id, group string, gates []Gate) pnSteps {
	g := &p.bot(id).gates
	g.init()
	var mine []Gate
	for _, x := range gates {
		if pnGroupKey(x) == group {
			mine = append(mine, x)
		}
	}
	var open []Gate
	for _, x := range mine {
		if _, done := g.answered[x.ID]; !done {
			open = append(open, x)
		}
	}
	sending := g.sending[group]
	chosen, hasChosen := g.chosen[group]
	steps := slices.Clone(mine)
	if len(open) > 0 || sending != nil || hasChosen {
		add := func(x Gate) {
			if !slices.ContainsFunc(steps, func(s Gate) bool { return s.ID == x.ID }) {
				steps = append(steps, x)
			}
		}
		for _, a := range g.answered {
			if pnGroupKey(a.gate) == group {
				add(a.gate)
			}
		}
		if sending != nil {
			add(*sending)
		}
	}
	slices.SortStableFunc(steps, pnGateOrder)
	out := pnSteps{group: group, steps: steps, sending: sending != nil, done: len(open) == 0 && sending == nil && !hasChosen}
	if out.done {
		delete(g.at, group)
		delete(g.last, group)
		for gid, a := range g.answered {
			if pnGroupKey(a.gate) == group && !slices.ContainsFunc(mine, func(x Gate) bool { return x.ID == gid }) {
				delete(g.answered, gid)
			}
		}
		return out
	}
	if len(steps) == 0 {
		out.done = true
		return out
	}
	from := slices.IndexFunc(steps, func(x Gate) bool { return x.ID == g.last[group] })
	rotated := append(slices.Clone(steps[from+1:]), steps[:from+1]...)
	cur := steps[0]
	for _, x := range rotated {
		if _, done := g.answered[x.ID]; !done {
			cur = x
			break
		}
	}
	want := g.at[group]
	if want == "" && sending != nil {
		want = sending.ID
	}
	if i := slices.IndexFunc(steps, func(x Gate) bool { return x.ID == want }); i >= 0 {
		cur = steps[i]
	}
	out.current = cur
	if hasChosen && chosen.gate == cur.ID {
		out.chosen = chosen.key
	}
	if !cur.Held && sending == nil && !hasChosen {
		for _, x := range open {
			if !x.Held {
				out.skips = append(out.skips, x.ID)
			}
		}
	}
	return out
}

func (p *panelState) gateGroups(id string) []string {
	g := &p.bot(id).gates
	g.init()
	for _, x := range p.botGates(id) {
		if k := pnGroupKey(x); !slices.Contains(g.seen, k) {
			g.seen = append(g.seen, k)
		}
	}
	return g.seen
}

func (p *panelState) answerGate(id string, st pnSteps, option, text string) {
	g := &p.bot(id).gates
	gate := st.current
	if _, done := g.answered[gate.ID]; done || g.sending[st.group] != nil || !p.m.claim("gate:"+gate.ID) {
		return
	}
	g.sending[st.group] = &gate
	if option != "" {
		g.chosen[st.group] = pnChosen{gate.ID, option}
	}
	args := map[string]any{"gateId": gate.ID, "background": true}
	if option != "" {
		args["option"] = option
	} else {
		args["text"] = text
	}
	if look, ok := g.picked[gate.ID]; ok {
		args["look"] = look
	}
	p.bump()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Delivered bool `json:"delivered"`
			Pending   bool `json:"pending"`
		}
		err := p.m.do(ctx, "gate.answer", args, &reply)
		p.m.post(func() {
			p.m.release("gate:" + gate.ID)
			delete(g.sending, st.group)
			if err != nil {
				delete(g.chosen, st.group)
				kit.Toast(p.ctx, "error", kit.ErrorText(err))
				p.bump()
				return
			}
			if !reply.Delivered && !reply.Pending {
				kit.Toast(p.ctx, "", i18n.T("botpanel.gateKept"))
			}
			g.answered[gate.ID] = pnAnswer{option: option, text: text, gate: gate}
			g.last[st.group] = gate.ID
			moveOn := func() {
				delete(g.chosen, st.group)
				if g.at[st.group] == gate.ID {
					delete(g.at, st.group)
				}
				p.bump()
			}
			if option != "" && p.ctx != nil {
				if g.at[st.group] == "" {
					g.at[st.group] = gate.ID
				}
				p.bump()
				p.ctx.After(300*time.Millisecond, moveOn)
				return
			}
			moveOn()
		})
	}()
}

func (p *panelState) skipGates(ids []string) {
	for _, gid := range ids {
		p.skipped[gid] = true
	}
	p.bump()
	unhide := func() {
		for _, gid := range ids {
			delete(p.skipped, gid)
		}
		p.bump()
	}
	fail := func(err error) {
		msg := kit.ErrorText(err)
		if kit.ErrorCode(err) == "GATE_NOT_OPEN" {
			msg = i18n.T("botpanel.skipSettled")
		}
		kit.Toast(p.ctx, "error", msg)
	}
	call := func(op string, done func(error)) {
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			err := p.m.do(ctx, op, map[string]any{"gateIds": ids}, nil)
			p.m.post(func() { done(err) })
		}()
	}
	call("gate.skip", func(err error) {
		if err != nil {
			unhide()
			fail(err)
			return
		}
		kit.ToastAction(p.ctx, "", i18n.T("botpanel.skipped"), i18n.T("botpanel.undo"), func() {
			call("gate.unskip", func(err error) {
				if err != nil {
					fail(err)
					return
				}
				unhide()
			})
		})
	})
}

var pnRecommended = regexp.MustCompile(`(?i)\s*[(（](recommended|推荐)[)）]\s*$`)

func pnAskLabel(label string, best bool) (string, bool) {
	text := pnRecommended.ReplaceAllString(label, "")
	if text != "" && text != label {
		return text, true
	}
	return label, best
}

var pnGateLinkRE = regexp.MustCompile(`\[([^\]\n]+)\]\(rove://[^)\s]+\)`)

func pnContextText(text string) string { return pnGateLinkRE.ReplaceAllString(text, "$1") }
