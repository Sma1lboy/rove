package terminal

import (
	"context"
	"strings"
	"time"

	"rove-native/internal/feature/terminal/tabdata"
)

func (d *dock) Write(p []byte) (int, error) {
	d.mu.Lock()
	if d.closed {
		d.mu.Unlock()
		return len(p), nil
	}
	marker := string(p)
	if n := d.markers[marker]; n > 0 {
		if n <= 1 {
			delete(d.markers, marker)
		} else {
			d.markers[marker] = n - 1
		}
		if d.replaying > 0 {
			d.replaying--
		}
		d.mu.Unlock()
		return len(p), nil
	}
	replaying := d.replaying > 0
	d.mu.Unlock()
	filtered := filterInput(p, replaying)
	if len(filtered) == 0 {
		return len(p), nil
	}
	d.enqueueInput(string(filtered))
	return len(p), nil
}

func (d *dock) enqueueInput(data string) {
	d.mu.Lock()
	if d.closed || d.inputClosed {
		d.mu.Unlock()
		return
	}
	if d.attached && !d.alive {
		d.mu.Unlock()
		return
	}
	d.inItems = append(d.inItems, &inputItem{data: data})
	d.mu.Unlock()
	d.pumpInput()
}

func (d *dock) pumpInput() {
	d.mu.Lock()
	if d.closed || d.inputClosed || d.inFlight || len(d.inItems) == 0 || !d.attached || !d.alive || d.stream == "" {
		d.mu.Unlock()
		return
	}
	first := d.inItems[0]
	if first.seq == 0 {
		n := 1
		total := len(first.data)
		for n < len(d.inItems) && d.inItems[n].seq == 0 && total < maxInput {
			total += len(d.inItems[n].data)
			n++
		}
		var data string
		if n == 1 {
			data = first.data
		} else {
			var b strings.Builder
			b.Grow(total)
			for _, it := range d.inItems[:n] {
				b.WriteString(it.data)
			}
			data = b.String()
		}
		head, tail := splitUTF8(data, maxInput)
		rest := d.inItems[n:]
		merged := &inputItem{data: head}
		if tail != "" {
			d.inItems = append([]*inputItem{merged, {data: tail}}, rest...)
		} else {
			d.inItems = append([]*inputItem{merged}, rest...)
		}
		first = merged
	}
	d.inputSeq++
	first.seq = d.inputSeq
	d.inFlight = true
	item := first
	stream := d.stream
	data, seq, again := item.data, item.seq, item.again
	d.mu.Unlock()
	go d.sendInput(stream, item, data, seq, again)
}

func (d *dock) sendInput(stream string, item *inputItem, data string, seq uint64, again bool) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	args := map[string]any{
		"stream": stream,
		"data":   data,
		"from":   d.from,
		"seq":    seq,
	}
	if again {
		args["again"] = true
	}
	err := d.mgr.do(ctx, "term.input", args, nil)
	d.mu.Lock()
	d.inFlight = false
	if err == nil {
		d.removeInputLocked(item)
		d.mu.Unlock()
		d.pumpInput()
		return
	}
	code := tabdata.APICode(err)
	if d.closed || d.inputClosed {
		d.removeInputLocked(item)
		d.mu.Unlock()
		return
	}
	if !d.alive {
		d.removeInputLocked(item)
		d.mu.Unlock()
		return
	}
	switch code {
	case "NOT_CONNECTED":
		item.again = true
		d.mu.Unlock()
	case "NOT_ATTACHED":
		item.again = false
		d.mu.Unlock()
		d.mgr.dispatch(func() { d.p.reattachDock(d) })
	case "UNCONFIRMED":
		text := d.parkInputLocked(item)
		d.mu.Unlock()
		d.mgr.dispatch(func() { d.p.parkHeld(d, text) })
	default:
		text := d.parkInputLocked(item)
		d.mu.Unlock()
		d.mgr.dispatch(func() { d.p.parkHeld(d, text) })
	}
}

func (d *dock) parkInputLocked(item *inputItem) string {
	d.removeInputLocked(item)
	held := append([]*inputItem{item}, d.inItems...)
	d.inItems = nil
	d.held = held
	return heldText(held)
}

func heldText(items []*inputItem) string {
	var b strings.Builder
	for _, it := range items {
		b.WriteString(it.data)
	}
	return shownKeys(b.String())
}

func (d *dock) removeInputLocked(item *inputItem) {
	for i, it := range d.inItems {
		if it == item {
			d.inItems = append(d.inItems[:i], d.inItems[i+1:]...)
			return
		}
	}
}

func (d *dock) dropInputsLocked() {
	d.inItems = nil
	d.held = nil
}

func (d *dock) releaseHeld() {
	d.mu.Lock()
	items := d.held
	d.held = nil
	for _, it := range items {
		it.again = false
	}
	if len(items) > 0 {
		d.inItems = append(items, d.inItems...)
	}
	d.mu.Unlock()
	d.pumpInput()
}

func (d *dock) discardHeld() {
	d.mu.Lock()
	d.held = nil
	d.mu.Unlock()
}

func (d *dock) ackLocked(chars int) {
	if chars <= 0 || d.closed || !d.attached {
		return
	}
	d.ackPending += chars
	if d.ackPending >= ackBatch {
		n := d.ackPending
		d.ackPending = 0
		if d.ackTimer != nil {
			d.ackTimer.Stop()
			d.ackTimer = nil
		}
		stream := d.stream
		go d.sendAck(stream, n)
		return
	}
	if d.ackTimer == nil {
		d.ackTimer = time.AfterFunc(ackIdle, d.flushAck)
	}
}

func (d *dock) flushAck() {
	d.mu.Lock()
	d.ackTimer = nil
	if d.closed || !d.attached || d.ackPending == 0 {
		d.mu.Unlock()
		return
	}
	n := d.ackPending
	d.ackPending = 0
	stream := d.stream
	d.mu.Unlock()
	d.sendAck(stream, n)
}

func (d *dock) sendAck(stream string, chars int) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = d.mgr.do(ctx, "term.ack", map[string]any{"stream": stream, "chars": chars}, nil)
}

func (d *dock) stopAckLocked() {
	if d.ackTimer != nil {
		d.ackTimer.Stop()
		d.ackTimer = nil
	}
	d.ackPending = 0
}
