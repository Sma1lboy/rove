package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"io"
	"log"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unsafe"

	"github.com/egoist/mygo/plugins/terminal"
	"github.com/egoist/mygo/style"
	"github.com/egoist/mygo/transfer"
	"github.com/egoist/mygo/ui"
)

var terminals = capability{
	name:  "terminal",
	host:  map[string]func(string){"term": termOp},
	kinds: map[string]kind{"term": {nil, mountTerm}},
	frame: termFrame,
}

func mountTerm(n *node, id string, st style.Attr) {
	i, _ := strconv.Atoi(id)
	n.el = termView(n, i).Style(st)
}

type term struct {
	id   int
	t    *terminal.Terminal
	done chan struct{}
	once sync.Once
	vp   terminal.Viewport

	node        *node
	bg          style.Color
	blink       bool
	cell, shown cursorAt
	cellAt      [2]int
	cover       unsafe.Pointer
	wait        *time.Timer
}

type terminalCursor = terminal.CursorPaint

const cursorUnder = terminal.CursorUnder

const cursorBlock = terminal.CursorBlock

var termMu sync.Mutex

var terms = map[int]*term{}

func termOf(id int) *term { termMu.Lock(); defer termMu.Unlock(); return terms[id] }

func (t *term) tell(k string, v any) { send(map[string]any{"t": "term", "id": t.id, "k": k, "v": v}) }

func (t *term) Read([]byte) (int, error) { <-t.done; return 0, io.EOF }

func (t *term) Write(b []byte) (int, error) {
	t.tell("data", string(b))
	return len(b), nil
}

func (t *term) Close() error { t.once.Do(func() { close(t.done) }); return nil }

type termOpts struct {
	Theme      map[string]any
	Family     string
	Size       float32
	LineHeight float32
	Cursor     string
	Blink      bool
	Rows       int
}

func (o termOpts) font() terminal.Font {
	return terminal.Font{Family: o.Family, Size: o.Size, LineHeight: o.LineHeight}
}

func (o termOpts) theme() *terminal.Theme {
	c := func(k string) style.Color {
		if o.Theme[k] == nil {
			return style.Color{}
		}
		return hex(o.Theme[k])
	}
	th := &terminal.Theme{Foreground: c("foreground"), Background: c("background"), Cursor: c("cursor"), CursorText: c("cursorAccent"), Selection: c("selectionBackground")}
	for i, n := range strings.Fields("black red green yellow blue magenta cyan white brightBlack brightRed brightGreen brightYellow brightBlue brightMagenta brightCyan brightWhite") {
		th.Palette[i] = c(n)
	}
	return th
}

func termNew(id int, o termOpts) {
	t := &term{id: id, done: make(chan struct{}), blink: o.Blink, bg: hex(o.Theme["background"])}
	x, err := terminal.New(terminal.Options{
		Conn: t, NoExitMessage: true, Padding: terminal.Padding{X: 0.01, Y: -1}, Font: o.font(), Theme: o.theme(), NoBlink: true, CursorPainter: t.cursor,
		Cursor:            map[string]terminal.CursorStyle{"bar": terminal.CursorBar, "underline": terminal.CursorUnderline}[o.Cursor],
		Scrollback:        o.Rows * 2048,
		OnResize:          func(cols, rows int) { t.tell("size", []int{cols, rows}) },
		OnSelectionChange: func(s terminal.SelectionState) { t.selected(s) },
		OnKey: func(m ui.Modifiers, k ui.Key) bool {
			sendKey(k, ui.KeyUnknown, m, false, m&ui.Super != 0)
			return false
		},
		OnCopy:   func(s string, _ terminal.CopySource) { t.tell("copied", s) },
		OpenLink: func(l string) bool { t.tell("link", l); return true },
		OnPaste: func(d transfer.Data) bool {
			if t.node != nil && pasteFiles(t.node.id) {
				return true
			}
			if slices.Contains(d.Formats(), transfer.Text) {
				return false
			}
			t.tell("image", nil)
			return true
		},
	})
	if err != nil {
		log.Print("terminal did not start: ", err)
		t.tell("failed", err.Error())
		return
	}
	t.t = x
	termMu.Lock()
	terms[id] = t
	termMu.Unlock()
}

func (t *term) selected(s terminal.SelectionState) {
	if s.Selecting {
		return
	}
	text := ""
	if s.Selected {
		text = t.t.Selection().Text
	}
	t.tell("select", text)
}

func (t *term) feed(b []byte, seq string) {
	a := upMS()
	t.t.Feed(b)
	latSince("feed", a, "")
	for _, m := range []struct{ name, on, off string }{{"bracketedPasteMode", "\x1b[?2004h", "\x1b[?2004l"}, {"applicationCursorKeysMode", "\x1b[?1h", "\x1b[?1l"}} {
		if on, off := bytes.LastIndex(b, []byte(m.on)), bytes.LastIndex(b, []byte(m.off)); on != off {
			t.tell("mode", []any{m.name, on > off})
		}
	}
	js("__fed(" + strconv.Itoa(t.id) + "," + seq + ")")
}

func termOp(arg string) {
	head, body, _ := strings.Cut(arg, "\n")
	f := strings.Fields(head)
	id, _ := strconv.Atoi(f[1])
	if f[0] == "new" {
		var o termOpts
		json.Unmarshal([]byte(body), &o)
		termNew(id, o)
		return
	}
	t := termOf(id)
	if t == nil {
		return
	}
	switch f[0] {
	case "feed":
		b, _ := base64.StdEncoding.DecodeString(body)
		t.feed(b, f[2])
	case "opts":
		var o termOpts
		json.Unmarshal([]byte(body), &o)
		onWindow(func() {
			t.blink, t.bg = o.Blink, hex(o.Theme["background"])
			t.t.SetFont(o.font())
			t.t.UseTheme(o.theme())
		})
	case "scroll":
		n, _ := strconv.Atoi(f[2])
		t.t.ScrollToRow(t.t.Viewport().Top + n)
	case "bottom":
		t.t.ScrollToBottom()
	case "paste":
		onWindow(func() { t.t.Paste(body) })
	case "clear":
		t.t.ClearSelection()
	case "snap":
		t.tell("snap", string(t.t.Snapshot()))
	case "close":
		termMu.Lock()
		delete(terms, id)
		termMu.Unlock()
		onWindow(t.unblink)
		t.t.Close()
	}
}

func termFrame() {
	termMu.Lock()
	defer termMu.Unlock()
	for _, t := range terms {
		t.blinkFrame()
		if v := t.t.Viewport(); v != t.vp {
			t.vp = v
			t.tell("view", []int{v.Top, v.Rows, v.Total})
		}
	}
}

func termView(n *node, id int) ui.Element {
	t := termOf(id)
	if t == nil {
		return ui.Box()
	}
	t.node = n
	focus, was := ui.NewSignal(false), false
	ui.Effect(func() {
		if on := focus.Get(); on != was {
			was = on
			focusedOn(n.id, on)
		}
	})
	return terminal.View(t.t).FocusBind(focus, true)
}
