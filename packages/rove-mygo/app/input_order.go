package main

import (
	"encoding/json"
	"sync/atomic"
	"time"
)

func send(v map[string]any) {
	active()
	b, _ := json.Marshal(v)
	jsCall("__event", string(b))
}

var jsBusy int

var busySince time.Time

var frameHeld atomic.Bool

func sendWait(v map[string]any) {
	if jsBusy++; jsBusy == 1 {
		busySince = time.Now()
	}
	active()
	b, _ := json.Marshal(v)
	jsCallAck("__event", string(b))
}

func acked() {
	win.Update(func() {
		ctx.Post(func() {
			jsBusy = max(0, jsBusy-1)
			if jsBusy == 0 {
				ctx.ReleaseInput()
			}
		})
	})
}
