package bots

import (
	"context"
	"fmt"
	"strings"
	"time"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func (p *panelState) sendFirst(app *state.App, botID string) {
	m := p.m
	c := p.convFor(botID)
	draft := m.draft("newconv/" + botID)
	text := draft.Peek()
	first := strings.TrimSpace(text)
	if first == "" || !m.claim("conv:"+botID) {
		return
	}
	args := map[string]any{"taskId": botID, "title": conversationTitle(first)}
	if c.bring.Peek() {
		args["bring"] = true
	}
	if pins := c.pins.Peek(); pins != nil {
		args["engine"] = pins.engine
		if pins.model != "" {
			args["model"] = pins.model
		}
		if pins.effort != "" {
			args["effort"] = pins.effort
		}
	}
	created := c.created
	c.sending.Set(true)
	c.err.Set("")
	go func() {
		var err error
		if created == "" {
			ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
			var reply struct {
				TaskID string `json:"taskId"`
			}
			err = m.do(ctx, "bots.chatNew", args, &reply)
			cancel()
			if err == nil && reply.TaskID == "" {
				err = fmt.Errorf("%s", i18n.Peek("bots.conversationFailed"))
			}
			created = reply.TaskID
		}
		if err != nil {
			m.post(func() {
				m.release("conv:" + botID)
				c.sending.Set(false)
				if kit.Uncertain(err) {
					c.err.Set(fmt.Sprintf(i18n.Peek("botpanel.newUnknown"), kit.ErrorText(err)))
					return
				}
				c.err.Set(kit.ErrorText(err))
			})
			return
		}
		once := m.onceToken("conv/"+botID, first)
		ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
		err = m.do(ctx, "tab.send", map[string]any{"taskId": created, "tabId": "tab-1", "prompt": first, "once": once}, nil)
		cancel()
		m.post(func() {
			m.release("conv:" + botID)
			c.sending.Set(false)
			if err != nil {
				c.created = created
				c.err.Set(fmt.Sprintf(i18n.Peek("botpanel.sendFailed"), kit.ErrorText(err)))
				return
			}
			m.clearOnce("conv/"+botID, first)
			c.created = ""
			c.pins.Set(nil)
			c.bring.Set(false)
			if draft.Peek() == text {
				draft.Set("")
			}
			if m.NewConvOpen.Peek() && m.Selected.Peek() == botID {
				m.NewConvOpen.Set(false)
				app.Select(created)
			}
		})
	}()
}
