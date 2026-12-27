package terminal

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"io"
	"os"
	"regexp"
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
