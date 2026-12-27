package terminal

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"io"
	"os"
	"regexp"
	"rove-native/internal/kit"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"

	myterm "github.com/egoist/mygo/plugins/terminal"
)

const (
	ackBatch    = 64 * 1024
	pendingMax  = 1024
	maxInput    = 64 * 1024
	shownKeysTo = 48
)

var (
	ackIdle     = 20 * time.Millisecond
	resizeDelay = 60 * time.Millisecond

	hostAnswered = regexp.MustCompile(`\x1b\[\?[0-9;]*c|\x1b\[\??[0-9;]*\$y|\x1b\[\?997;[12]n|\x1b\](?:10|11);[^\x07\x1b]*(?:\x07|\x1b\\)`)
	reportSeq    = regexp.MustCompile(`\x1b\[[?>=]?[0-9;]*(?:[cnRt]|\$y)|\x1b\[\?[0-9;]*u|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[P_][^\x1b]*\x1b\\`)
)

type attachReply struct {
	Stream   string `json:"stream"`
	Alive    bool   `json:"alive"`
	Restored bool   `json:"restored"`
	Replay   string `json:"replay"`
	Cols     int    `json:"cols"`
	Rows     int    `json:"rows"`
}

type frameKind int

const (
	frameData frameKind = iota
	frameReset
	frameExit
)

type frame struct {
	kind   frameKind
	stream string
	data   string
	code   *int
}

type inputItem struct {
	data  string
	seq   uint64
	again bool
}

type dock struct {
	mgr      *manager
	p        *pane
	gen      int
	task     string
	tab      string
	leaf     string
	term     *myterm.Terminal
	from     string
	closedCh chan struct{}

	mu          sync.Mutex
	closed      bool
	gridCols    int
	gridRows    int
	started     bool
	attaching   bool
	attached    bool
	alive       bool
	stream      string
	epoch       int
	sentCols    int
	sentRows    int
	pending     []frame
	overflow    bool
	resizeTimer *time.Timer

	replaying int
	replaySeq int
	markers   map[string]int

	inputClosed bool
	inputSeq    uint64
	inItems     []*inputItem
	inFlight    bool
	held        []*inputItem

	ackPending int
	ackTimer   *time.Timer

	fg string
	bg string

	rewriter ansiRewriter
}

func newDock(mgr *manager, p *pane, gen int, taskID, tabID, leaf, fg, bg string) *dock {
	d := &dock{
		mgr:      mgr,
		p:        p,
		gen:      gen,
		task:     taskID,
		tab:      tabID,
		leaf:     leaf,
		from:     newID(),
		closedCh: make(chan struct{}),
		fg:       fg,
		bg:       bg,
	}
	d.rewriter.setColors(fg, bg)
	return d
}

var dockSeq atomic.Uint64

func newID() string {
	var b [12]byte
	if _, err := rand.Read(b[:]); err == nil {
		return hex.EncodeToString(b[:])
	}
	return fmt.Sprintf("dock-%d-%d", os.Getpid(), dockSeq.Add(1))
}

func clampCols(cols int) int {
	if cols < 10 {
		return 10
	}
	if cols > 1000 {
		return 1000
	}
	return cols
}

func clampRows(rows int) int {
	if rows < 4 {
		return 4
	}
	if rows > 500 {
		return 500
	}
	return rows
}

func filterInput(p []byte, replaying bool) []byte {
	out := p
	if replaying {
		out = reportSeq.ReplaceAll(out, nil)
	}
	return hostAnswered.ReplaceAll(out, nil)
}

func shownKeys(data string) string {
	var b strings.Builder
	for _, r := range data {
		switch r {
		case '\r', '\n':
			b.WriteString("⏎")
		case '\t':
			b.WriteString("⇥")
		case 0x7f:
			b.WriteString("⌫")
		case 0x1b:
			b.WriteString("⎋")
		default:
			if r < 0x20 {
				b.WriteByte('^')
				b.WriteRune(r + 64)
			} else {
				b.WriteRune(r)
			}
		}
	}
	s := b.String()
	runes := []rune(s)
	if len(runes) <= shownKeysTo {
		return s
	}
	return string(runes[:shownKeysTo]) + "…"
}

func splitUTF8(s string, max int) (head, tail string) {
	if len(s) <= max {
		return s, ""
	}
	cut := max
	for cut > 0 && !utf8.RuneStart(s[cut]) {
		cut--
	}
	if cut == 0 {
		cut = max
	}
	return s[:cut], s[cut:]
}

func (d *dock) Read([]byte) (int, error) {
	<-d.closedCh
	return 0, io.EOF
}

func (d *dock) Close() error {
	d.shutdown()
	return nil
}

func (d *dock) shutdown() string {
	d.mu.Lock()
	if d.closed || d.closedCh == nil {
		d.mu.Unlock()
		return ""
	}
	d.closed = true
	key := d.stream
	d.stream = ""
	d.attached = false
	d.alive = false
	d.pending = nil
	d.inItems = nil
	d.held = nil
	d.inputClosed = true
	d.stopAckLocked()
	if d.resizeTimer != nil {
		d.resizeTimer.Stop()
		d.resizeTimer = nil
	}
	d.replaying = 0
	d.markers = nil
	if d.closedCh != nil {
		close(d.closedCh)
	}
	d.mu.Unlock()
	return key
}

func (d *dock) Resize(cols, rows int) error {
	d.mu.Lock()
	if d.closed {
		d.mu.Unlock()
		return nil
	}
	d.gridCols, d.gridRows = cols, rows
	if !d.started {
		d.started = true
		d.attaching = true
		cc, rr := clampCols(cols), clampRows(rows)
		d.mu.Unlock()
		go d.runAttach(cc, rr)
		return nil
	}
	if d.attached && d.alive {
		d.scheduleResizeLocked()
	}
	d.mu.Unlock()
	return nil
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

func (d *dock) isAttachedAlive() bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	return !d.closed && d.attached && d.alive && d.stream != ""
}

func (d *dock) isAttaching() bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	return !d.closed && d.attaching
}

func (d *dock) hasScreen() bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	return !d.closed && d.stream != ""
}

func (d *dock) markDead() {
	d.mu.Lock()
	if !d.closed {
		d.alive = false
		d.dropInputsLocked()
		d.stopAckLocked()
	}
	d.mu.Unlock()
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
		if kit.ErrorCode(err) == "NOT_ATTACHED" {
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
	code := kit.ErrorCode(err)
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
