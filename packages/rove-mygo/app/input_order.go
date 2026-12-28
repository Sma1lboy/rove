package main

import (
	"encoding/json"
	"sync/atomic"
	"time"

	"github.com/egoist/mygo/ui"
)

func send(v map[string]any) {
	active()
	b, _ := json.Marshal(v)
	jsCall("__event", string(b))
}

const pageTimeout = 20 * time.Second

type inputGate struct {
	pending      int
	waitingSince time.Time
}

func (g *inputGate) resetQueue(c *ui.Context) {
	c.HoldInput(func() bool { return g.pending > 0 })
}

func (g *inputGate) wait(now time.Time) {
	if g.pending == 0 {
		g.waitingSince = now
	}
	g.pending++
}

func (g *inputGate) acknowledge(c *ui.Context, now time.Time) {
	if g.pending == 0 {
		return
	}
	if now.Sub(g.waitingSince) >= pageTimeout {
		g.resetQueue(c)
	}
	g.waitingSince = now
	g.pending--
	if g.pending == 0 {
		c.ReleaseInput()
	}
}

var pageInput inputGate

var frameHeld atomic.Bool

func sendWait(v map[string]any) {
	pageInput.wait(time.Now())
	active()
	b, _ := json.Marshal(v)
	jsCallAck("__event", string(b))
}

func acked() {
	onWindow(func() {
		ctx.Post(func() { pageInput.acknowledge(ctx, time.Now()) })
	})
}
