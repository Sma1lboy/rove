package terminal

import (
	"context"
	"encoding/base64"
	"fmt"
	"time"

	"rove-native/internal/feature/terminal/tabdata"
)

type attachReply struct {
	Stream   string `json:"stream"`
	Alive    bool   `json:"alive"`
	Restored bool   `json:"restored"`
	Replay   string `json:"replay"`
	Cols     int    `json:"cols"`
	Rows     int    `json:"rows"`
}

func (d *dock) startAttach() {
	d.mu.Lock()
	if d.closed || d.attaching {
		d.mu.Unlock()
		return
	}
	if d.gridCols <= 0 || d.gridRows <= 0 {
		d.mu.Unlock()
		return
	}
	d.started = true
	d.attaching = true
	cc, rr := clampCols(d.gridCols), clampRows(d.gridRows)
	d.mu.Unlock()
	go d.runAttach(cc, rr)
}

func (d *dock) runAttach(cols, rows int) {
	d.mu.Lock()
	epoch := d.epoch
	d.mu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var res attachReply
	args := map[string]any{
		"taskId": d.task,
		"tabId":  d.tab,
		"cols":   cols,
		"rows":   rows,
		"acks":   true,
	}
	if d.leaf != "" && d.leaf != "leaf-1" {
		args["leafId"] = d.leaf
	}
	err := d.mgr.do(ctx, "term.attach", args, &res)
	applied := attachApplied{}
	if err == nil {
		applied = d.applyAttach(res, epoch)
	}
	d.mgr.dispatch(func() { d.p.finishAttach(d, epoch, res, err, applied) })
}

type attachApplied struct {
	applied bool
	ended   bool
	retry   bool
	code    *int
}

func (d *dock) applyAttach(res attachReply, epoch int) attachApplied {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.closed || d.epoch != epoch || res.Stream == "" {
		if d.epoch == epoch && !d.closed {
			d.attaching = false
		}
		return attachApplied{}
	}
	d.attaching = false
	d.stopAckLocked()
	if d.resizeTimer != nil {
		d.resizeTimer.Stop()
		d.resizeTimer = nil
	}
	d.stream = res.Stream
	d.attached = true
	d.alive = res.Alive
	d.sentCols, d.sentRows = res.Cols, res.Rows
	if res.Cols > 0 && res.Rows > 0 && d.term != nil {
		d.term.Resize(res.Cols, res.Rows)
	}
	out := attachApplied{applied: true}
	pending := d.pending
	d.pending = nil
	if d.term != nil {
		d.replayLocked(res.Replay)
		for i := range pending {
			if pending[i].stream != res.Stream {
				continue
			}
			if pending[i].kind == frameExit {
				out.ended = true
				out.code = pending[i].code
			}
			d.handleFrameLocked(&pending[i])
		}
	}
	if d.overflow {
		d.overflow = false
		out.retry = true
		return out
	}
	if d.attached && d.alive && d.term != nil {
		if cc, rr := clampCols(d.gridCols), clampRows(d.gridRows); d.gridCols > 0 && d.gridRows > 0 && (cc != d.sentCols || rr != d.sentRows) {
			d.sendResizeLocked()
		}
	}
	return out
}

func (d *dock) replayLocked(replayB64 string) {
	raw, err := base64.StdEncoding.DecodeString(replayB64)
	if err != nil {
		return
	}
	d.rewriter.reset()
	raw = d.rewriter.write(raw)
	d.replaying++
	marker := fmt.Sprintf("\x00rove-replay-%d-%d\x00", d.gen, d.replaySeq)
	d.replaySeq++
	if d.markers == nil {
		d.markers = map[string]int{}
	}
	d.markers[marker] = 1
	data := make([]byte, 0, len(raw)+2)
	data = append(data, 0x1b, 'c')
	data = append(data, raw...)
	d.term.Feed(data)
	d.term.Send([]byte(marker))
}

func (d *dock) handleFrameLocked(f *frame) {
	switch f.kind {
	case frameData:
		raw, err := base64.StdEncoding.DecodeString(f.data)
		if err == nil && d.term != nil {
			d.term.Feed(d.rewriter.write(raw))
		}
		d.ackLocked(len(f.data))
	case frameReset:
		d.replayLocked(f.data)
		d.ackLocked(len(f.data))
	case frameExit:
		d.alive = false
		d.dropInputsLocked()
		d.stopAckLocked()
	}
}

func (d *dock) onData(stream, data string) {
	if data == "" {
		return
	}
	d.onFrame(frame{kind: frameData, stream: stream, data: data})
}

func (d *dock) onReset(stream, replay string) {
	d.onFrame(frame{kind: frameReset, stream: stream, data: replay})
}

func (d *dock) onFrame(f frame) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.closed {
		return
	}
	if !d.attached {
		if !d.attaching {
			return
		}
		if d.overflow {
			return
		}
		if len(d.pending) >= pendingMax {
			d.pending = nil
			d.overflow = true
			return
		}
		d.pending = append(d.pending, f)
		return
	}
	if f.stream != d.stream {
		return
	}
	d.handleFrameLocked(&f)
}

func (d *dock) onExit(stream string, code *int) {
	d.mu.Lock()
	if d.closed {
		d.mu.Unlock()
		return
	}
	if !d.attached {
		if d.attaching {
			if d.overflow {
				d.mu.Unlock()
				return
			}
			if len(d.pending) >= pendingMax {
				d.pending = nil
				d.overflow = true
				d.mu.Unlock()
				return
			}
			d.pending = append(d.pending, frame{kind: frameExit, stream: stream, code: code})
		}
		d.mu.Unlock()
		return
	}
	if stream != d.stream {
		d.mu.Unlock()
		return
	}
	d.handleFrameLocked(&frame{kind: frameExit, stream: stream, code: code})
	d.mu.Unlock()
	d.mgr.dispatch(func() { d.p.finishExit(d, code) })
}

func (d *dock) onSize(stream string, cols, rows int) {
	if cols < 1 || rows < 1 {
		return
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.closed || !d.attached || stream != d.stream || d.term == nil {
		return
	}
	d.term.Resize(cols, rows)
}

func (d *dock) onDisconnected() {
	d.mu.Lock()
	d.detachLocked()
	d.mu.Unlock()
}

func (d *dock) park() string {
	d.mu.Lock()
	stream := d.detachLocked()
	d.mu.Unlock()
	return stream
}

func (d *dock) detachLocked() string {
	stream := d.stream
	d.epoch++
	d.attached = false
	d.alive = false
	d.stream = ""
	d.attaching = false
	d.pending = nil
	d.overflow = false
	d.sentCols, d.sentRows = 0, 0
	d.stopAckLocked()
	if d.resizeTimer != nil {
		d.resizeTimer.Stop()
		d.resizeTimer = nil
	}
	return stream
}

func (d *dock) attachFailed() {
	d.mu.Lock()
	if !d.closed {
		d.attaching = false
		d.stopAckLocked()
	}
	d.mu.Unlock()
}

func (d *dock) staleEpoch(epoch int) bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.closed || d.epoch != epoch
}

func (d *dock) scheduleResizeLocked() {
	if d.resizeTimer != nil {
		d.resizeTimer.Stop()
	}
	d.resizeTimer = time.AfterFunc(resizeDelay, d.flushResize)
}

func (d *dock) flushResize() {
	d.mu.Lock()
	d.resizeTimer = nil
	if d.closed || !d.attached || !d.alive {
		d.mu.Unlock()
		return
	}
	d.sendResizeLocked()
	d.mu.Unlock()
}

func (d *dock) sendResizeLocked() {
	if d.gridCols <= 0 || d.gridRows <= 0 {
		return
	}
	cols, rows := clampCols(d.gridCols), clampRows(d.gridRows)
	if d.sentCols == cols && d.sentRows == rows {
		return
	}
	d.sentCols, d.sentRows = cols, rows
	stream := d.stream
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		err := d.mgr.do(ctx, "term.resize", map[string]any{"stream": stream, "cols": cols, "rows": rows}, nil)
		if tabdata.APICode(err) == "NOT_ATTACHED" {
			d.mgr.dispatch(func() { d.p.reattachDock(d) })
		}
	}()
}

func (d *dock) setColors(fg, bg string) {
	d.mu.Lock()
	changed := d.fg != fg || d.bg != bg
	d.fg, d.bg = fg, bg
	d.rewriter.setColors(fg, bg)
	d.mu.Unlock()
	if changed {
		d.syncColors()
	}
}

func (d *dock) needsRecolor() bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.rewriter.used && !d.closed && d.attached && d.alive && d.stream != ""
}

func (d *dock) syncColors() {
	d.mu.Lock()
	stream := d.stream
	alive := !d.closed && d.attached && d.alive && stream != ""
	fg, bg := d.fg, d.bg
	d.mu.Unlock()
	if !alive || fg == "" || bg == "" {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = d.mgr.do(ctx, "term.colors", map[string]any{"stream": stream, "foreground": fg, "background": bg}, nil)
	}()
}
