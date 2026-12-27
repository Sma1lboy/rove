package bots

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type pnConn struct {
	id      string
	on      bool
	account string
	agent   string
}

type pnHandoff struct {
	id, name, fromID, fromName, toID, toName, botID string
}

func (h pnHandoff) kind() string {
	switch {
	case h.fromID == h.toID:
		return "none"
	case h.toID == "":
		return "release"
	case h.fromID != "":
		return "take"
	}
	return "give"
}

func (p *panelState) botName(taskID, fallback string) string {
	pl := p.m.Payload.Peek()
	for _, list := range [][]Task{pl.Tasks, pl.Archived} {
		for _, t := range list {
			if t.ID == taskID && isBot(t) && t.Label != "" {
				return t.Label
			}
		}
	}
	if fallback != "" {
		return fallback
	}
	return taskID
}

func (p *panelState) conns(id string) []pnConn {
	b := p.bot(id)
	var out []pnConn
	for _, cid := range []string{"lark", "weixin"} {
		c := pnConn{id: cid}
		if row := p.chat.val.row(cid); row != nil {
			c.on, c.account, c.agent = row.Connected, row.Account, row.BotTaskID
		}
		if moved, ok := b.moved[cid]; ok {
			c.agent = ""
			if moved != nil {
				c.agent = *moved
			}
		}
		out = append(out, c)
	}
	acc := p.hub.val.account()
	return append(out, pnConn{id: "github", on: acc != "", account: acc})
}

func (p *panelState) isOn(id string, c pnConn) bool {
	if c.id != "github" {
		return c.agent == id
	}
	return !slices.Contains(p.bot(id).off.val.Off, c.id)
}

func (p *panelState) connHealth(id string, c pnConn) (down bool, state, fix string) {
	row := p.chat.val.row(c.id)
	if c.id == "github" || !p.isOn(id, c) || row == nil || !row.Connected || row.Health == nil {
		return
	}
	state = i18n.T("botpanel.state." + row.Health.State)
	if row.Health.State != "down" {
		return false, state, ""
	}
	name := i18n.T("botpanel." + c.id)
	command := map[string]string{"lark": "rove lark connect", "weixin": "rove weixin login"}[c.id]
	if row.Health.Fault == "signedOut" && c.id == "lark" {
		command = "lark-cli config init"
	}
	switch row.Health.Fault {
	case "keychain", "missing", "daemon":
		fix = i18n.T("botpanel.fix." + row.Health.Fault)
	case "signedOut":
		fix = fmt.Sprintf(i18n.T("botpanel.fix.signedOut"), name, command)
	default:
		fix = fmt.Sprintf(i18n.T("botpanel.fix."+row.Health.Fault), name)
	}
	return true, state, fix
}

func (p *panelState) connSub(id string, c pnConn) (text, tip string) {
	switch {
	case !c.on:
		text = i18n.T("botpanel.connect")
	case c.id == "github":
		if slices.Contains(p.bot(id).off.val.Off, c.id) {
			text = i18n.T("botpanel.connOff")
		} else {
			text = c.account
		}
	case p.isOn(id, c):
		if down, state, fix := p.connHealth(id, c); down {
			return state, fix
		}
		text = i18n.T("botpanel.connHere")
	case c.agent != "":
		text = fmt.Sprintf(i18n.T("botpanel.connElse"), p.botName(c.agent, p.connBotName(c.agent)))
	default:
		text = i18n.T("botpanel.connNone")
	}
	return text, text
}

func (p *panelState) connBotName(taskID string) string {
	for _, r := range p.chat.val.Connectors {
		if r.BotTaskID == taskID {
			return r.BotName
		}
	}
	return ""
}

func (p *panelState) flip(app *state.App, id string, c pnConn) {
	on := p.isOn(id, c)
	if c.id == "github" {
		p.allow(id, c.id, !on)
		return
	}
	bot, _ := p.botTask(id)
	h := pnHandoff{id: c.id, name: i18n.T("botpanel." + c.id), botID: id}
	if c.agent != "" {
		h.fromID, h.fromName = c.agent, p.botName(c.agent, p.connBotName(c.agent))
	}
	if !on {
		h.toID, h.toName = id, bot.Name()
	}
	if p.handBusy[c.id] || h.kind() == "none" {
		return
	}
	if h.kind() == "give" {
		p.handoff(h)
		return
	}
	p.hand = h
	p.handOpen.Set(true)
}

func pnHandoffDialog(app *state.App, p *panelState) {
	h := func() pnHandoff { return p.hand }
	part := func() string {
		if h().kind() == "take" {
			return "handTake"
		}
		return "handRelease"
	}
	kit.Confirm(app, kit.ConfirmProps{
		Key:  "botpanel-hand",
		Open: p.handOpen,
		Title: func() string {
			if part() == "handTake" {
				return fmt.Sprintf(i18n.T("botpanel.handTakeT"), h().name, h().toName)
			}
			return fmt.Sprintf(i18n.T("botpanel.handReleaseT"), h().name)
		},
		Body: func() string {
			if part() == "handTake" {
				return fmt.Sprintf(i18n.T("botpanel.handTakeB"), h().name, h().fromName, h().toName)
			}
			return fmt.Sprintf(i18n.T("botpanel.handReleaseB"), h().name, h().fromName)
		},
		Action: func() string {
			if part() == "handTake" {
				return fmt.Sprintf(i18n.T("botpanel.handTakeOk"), h().toName)
			}
			return i18n.T("botpanel.handReleaseOk")
		},
		OnConfirm: func() { p.handoff(p.hand) },
	})
}

func (p *panelState) handoff(h pnHandoff) {
	if p.handBusy[h.id] {
		return
	}
	p.handBusy[h.id] = true
	p.bump()
	go func() {
		rows, msg, keep := p.move(h)
		p.m.post(func() {
			delete(p.handBusy, h.id)
			if keep {
				p.chat.val, p.chat.has = rows, true
				holder := ""
				if r := rows.row(h.id); r != nil {
					holder = r.BotTaskID
				}
				p.bot(h.botID).moved[h.id] = &holder
			}
			p.bump()
			if msg != "" {
				kit.Toast(p.ctx, "error", msg)
				return
			}
			if h.toID != "" {
				kit.Toast(p.ctx, "", fmt.Sprintf(i18n.T("botpanel.handNow"), h.name, h.toName))
			} else {
				kit.Toast(p.ctx, "", fmt.Sprintf(i18n.T("botpanel.handNowNone"), h.name))
			}
		})
	}()
}

func (p *panelState) move(h pnHandoff) (pnChat, string, bool) {
	ask := func(op string, args any, out any) error {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		return p.m.do(ctx, op, args, out)
	}
	goes := func(c pnChat) string {
		if r := c.row(h.id); r != nil && r.BotTaskID != "" {
			return fmt.Sprintf(i18n.Peek("botpanel.handGoes"), h.name, p.peekName(r))
		}
		return fmt.Sprintf(i18n.Peek("botpanel.handGoesNone"), h.name)
	}
	holds := func(c pnChat, want string) bool {
		r := c.row(h.id)
		if r == nil {
			return want == ""
		}
		return r.BotTaskID == want
	}
	var before pnChat
	if err := ask("connectors.chat", map[string]any{}, &before); err != nil {
		return before, fmt.Sprintf(i18n.Peek("botpanel.handNotTried"), h.name) + " (" + kit.ErrorText(err) + ")", false
	}
	if !holds(before, h.fromID) {
		return before, i18n.Peek("botpanel.handChanged") + " " + goes(before), true
	}
	var to any
	if h.toID != "" {
		to = h.toID
	}
	if err := ask("connectors.chatUpdate", map[string]any{"id": h.id, "botTaskId": to}, nil); err != nil {
		var api *bridge.APIError
		if errors.As(err, &api) && api.Code != "NOT_CONNECTED" && !kit.Uncertain(err) {
			if h.fromID == "" {
				return before, fmt.Sprintf(i18n.Peek("botpanel.handStaysNone"), h.name) + " (" + kit.ErrorText(err) + ")", false
			}
			return before, fmt.Sprintf(i18n.Peek("botpanel.handStays"), h.name, h.fromName) + " (" + kit.ErrorText(err) + ")", false
		}
		return before, fmt.Sprintf(i18n.Peek("botpanel.handUnknown"), h.name) + " (" + kit.ErrorText(err) + ")", false
	}
	var after pnChat
	if err := ask("connectors.chat", map[string]any{}, &after); err != nil {
		return after, fmt.Sprintf(i18n.Peek("botpanel.handUnknown"), h.name) + " (" + kit.ErrorText(err) + ")", false
	}
	if !holds(after, h.toID) {
		return after, i18n.Peek("botpanel.handNotThere") + " " + goes(after), true
	}
	return after, "", true
}

func (p *panelState) peekName(r *pnConnRow) string {
	if r.BotName != "" {
		return r.BotName
	}
	return r.BotTaskID
}

func (p *panelState) allow(id, conn string, on bool) {
	b := p.bot(id)
	key := "allow:" + id + conn
	if !p.m.claim(key) {
		return
	}
	old := b.off.val.Off
	next := slices.DeleteFunc(slices.Clone(old), func(c string) bool { return c == conn })
	if !on {
		next = append(next, conn)
	}
	b.off.val.Off = next
	p.bump()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply pnOff
		err := p.m.do(ctx, "bots.connectorSet", map[string]any{"taskId": id, "tabId": "tab-1", "id": conn, "on": on}, &reply)
		p.m.post(func() {
			p.m.release(key)
			if err != nil {
				b.off.val.Off = old
				kit.Toast(p.ctx, "error", kit.ErrorText(err))
			} else if reply.Off != nil {
				b.off.val.Off = reply.Off
			}
			p.bump()
		})
	}()
}

var pnConnIcon = map[string]string{"weixin": "brand-wechat", "github": "brand-github"}

func pnConnectors(app *state.App, p *panelState, id string) {
	sz := kit.Type(app)
	b := p.bot(id)
	ui.DynamicOn(func() string {
		p.m.Payload.Get()
		return p.key(p.chat.val, p.chat.has, p.chat.failed, p.chat.stale, p.hub.val, p.hub.has, p.hub.failed, p.hub.stale, b.off.val, b.moved, p.handBusy)
	}, func(string) {
		pnSection(app, i18n.T("botpanel.connectors"), 0, func() {
			ready := p.chat.has && p.hub.has
			if !ready {
				if p.hub.failed && !p.chat.failed {
					pnPending(app, &p.hub, "botpanel-conn-retry", 2, func() { p.loadHub() })
				} else {
					pnPending(app, &p.chat, "botpanel-conn-retry", 2, func() { p.loadChat(); p.loadHub() })
				}
				return
			}
			ui.Box().Style(s.Width(s.Fill), s.Gap(8), s.Columns(s.RepeatAutoFill(s.Fr(1).Min(152))), pnDim(p.chat.stale || p.hub.stale)).Children(func() {
				for _, c := range p.conns(id) {
					pnConnCard(app, p, id, c)
				}
			})
			pnText(app, i18n.T("botpanel.connNote"), sz.Meta, pnSubtle, s.Wrap(true), s.PaddingTop(4))
		})
	})
}

func pnConnCard(app *state.App, p *panelState, id string, c pnConn) {
	sz := kit.Type(app)
	name := i18n.T("botpanel." + c.id)
	sub, tip := p.connSub(id, c)
	style := []s.Attr{
		s.MinWidth(0), s.MinHeight(48), s.Padding(8), s.Gap(8), s.Align(s.Center), s.Radius(6), s.BorderWidth(1),
		s.BorderColor(pnColor(app, func(pal theme.Palette) s.Color { return pal.Line })),
	}
	if c.on {
		style = append(style, s.Background(pnColor(app, func(pal theme.Palette) s.Color { return pal.Surface })))
	} else {
		style = append(style, s.BorderStyle(s.Dashed))
	}
	ui.Row().Style(style...).Key("botpanel-conn:" + c.id).Children(func() {
		color := pnInk
		if !c.on {
			color = pnMuted
		}
		icon := []s.Attr{s.Width(18), s.Height(18), s.NoShrink(true), s.TextColor(pnColor(app, color))}
		if c.id == "lark" {
			ui.Icon(pnFeather).Style(icon...)
		} else {
			icons.Icon(pnConnIcon[c.id]).Style(icon...)
		}
		ui.Column().Style(s.Grow(1), s.MinWidth(0)).Children(func() {
			pnLine(app, name, sz.Body, color)
			if c.on {
				pnLine(app, sub, sz.Meta, pnSubtle).Tooltip(tip)
			} else {
				pnLink(app, "botpanel-connect:"+c.id, sub, func() { feature.OpenConnectors(app, c.id) }, "")
			}
		})
		if c.on {
			label := fmt.Sprintf(i18n.T("botpanel.connSwitch"), name)
			hint := ""
			if c.id != "github" {
				label = fmt.Sprintf(i18n.T("botpanel.connAnswers"), name)
				hint = i18n.T("botpanel.connTake")
				if p.isOn(id, c) {
					hint = i18n.T("botpanel.connGiveBack")
				}
			}
			pnSwitch(app, "botpanel-conn-switch:"+c.id, label, hint, func() bool {
				p.rev.Get()
				return p.isOn(id, c)
			}, func() { p.flip(app, id, c) })
		}
	})
}
