package textdoc

import (
	"errors"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

const (
	PhaseLoading = "loading"
	PhaseReady   = "ready"
	PhaseGone    = "gone"
	PhaseFailed  = "failed"
)

const (
	saveAfterMs     = 800
	saveLongAfterMs = 3000
	saveLongChars   = 4 * 1024 * 1024
	retryMs         = 5000
	pollMs          = 2000
	mark            = "\uFEFF"
)

type Disk struct {
	Text     string `json:"text"`
	Rev      string `json:"rev"`
	Encoding string `json:"encoding,omitempty"`
	ReadOnly string `json:"readOnly,omitempty"`
	Path     string `json:"path,omitempty"`
}

type Conflict struct {
	Disk *Disk
	Kept string
}

type State struct {
	Phase    string
	Text     string
	Disk     *Disk
	Conflict *Conflict
	Held     bool
	Saving   bool
	Error    string
	Refused  bool
	Outside  int
	Locked   bool
}

type WriteReply struct {
	Rev         string
	Locked      bool
	Conflict    *Disk
	HasConflict bool
	Kept        string
}

type Source interface {
	Key() string
	Name() string
	Read(known string) (*Disk, bool, error)
	Write(text, base string) (WriteReply, error)
}

type TextDoc struct {
	app    *state.App
	src    Source
	drafts *Drafts
	slot   string
	State  *ui.Signal[State]

	visible    bool
	closed     bool
	timer      *time.Timer
	pollTimer  *time.Timer
	timerGen   int
	readSeq    int
	writeBusy  bool
	readBusy   bool
	markPrefix string
	owing      string
	undoReload *snapshot
}

type snapshot struct {
	Text string
	Disk *Disk
}

func New(app *state.App, src Source, drafts *Drafts) *TextDoc {
	d := &TextDoc{app: app, src: src, drafts: drafts, State: ui.NewSignal(State{Phase: PhaseLoading})}
	if drafts != nil {
		d.slot = src.Key()
	}
	return d
}

func (d *TextDoc) post(fn func()) {
	if d.app != nil {
		d.app.Post(fn)
		return
	}
	fn()
}

func (d *TextDoc) peek() State { return d.State.Peek() }

func (d *TextDoc) put(fn func(*State)) {
	d.State.Update(func(s State) State { fn(&s); return s })
}

func (d *TextDoc) Unsaved() bool {
	s := d.peek()
	return s.Phase == PhaseReady && (s.Conflict != nil || s.Disk == nil || s.Text != s.Disk.Text)
}

func (d *TextDoc) HasPending() bool {
	return d.Unsaved()
}

func (d *TextDoc) SetVisible(on bool) {
	if d.closed {
		return
	}
	d.visible = on
	if on {
		d.refresh()
		d.armPoll()
	} else {
		d.stopPoll()
	}
}

func (d *TextDoc) Close() {
	d.closed = true
	d.visible = false
	d.stopTimer()
	d.stopPoll()
	d.keepDraft()
	if d.HasPending() {
		go d.flushSave()
	}
}

func (d *TextDoc) armPoll() {
	if d.pollTimer != nil || !d.visible || d.closed {
		return
	}
	d.pollTimer = time.AfterFunc(pollMs*time.Millisecond, func() {
		d.post(func() {
			d.pollTimer = nil
			if !d.visible || d.closed {
				return
			}
			d.refresh()
			d.armPoll()
		})
	})
}

func (d *TextDoc) stopPoll() {
	if d.pollTimer != nil {
		d.pollTimer.Stop()
		d.pollTimer = nil
	}
}

func (d *TextDoc) stopTimer() {
	d.timerGen++
	if d.timer != nil {
		d.timer.Stop()
		d.timer = nil
	}
}

func (d *TextDoc) refresh() {
	if d.closed || d.readBusy || d.writeBusy {
		return
	}
	s := d.peek()
	if s.Saving {
		return
	}
	if d.visible {
		d.armPoll()
	}
	d.readBusy = true
	d.readSeq++
	seq := d.readSeq
	known := ""
	if s.Phase == PhaseReady {
		if s.Conflict != nil && s.Conflict.Disk != nil {
			known = s.Conflict.Disk.Rev
		} else if s.Disk != nil {
			known = s.Disk.Rev
		}
	}
	go func() {
		disk, unchanged, err := d.src.Read(known)
		d.post(func() {
			d.readBusy = false
			if d.readSeq != seq || d.closed {
				return
			}
			if err != nil {
				if d.peek().Phase != PhaseReady {
					d.put(func(st *State) {
						st.Phase = PhaseFailed
						st.Error = err.Error()
					})
				}
				return
			}
			if unchanged {
				return
			}
			d.arrive(disk)
		})
	}()
}

func (d *TextDoc) unmarked(disk *Disk) *Disk {
	if disk == nil || disk.ReadOnly != "" {
		return disk
	}
	d.markPrefix = ""
	if strings.HasPrefix(disk.Text, mark) {
		d.markPrefix = mark
	}
	if d.markPrefix == "" {
		return disk
	}
	cp := *disk
	cp.Text = strings.TrimPrefix(cp.Text, mark)
	return &cp
}

func (d *TextDoc) arrive(raw *Disk) {
	disk := d.unmarked(raw)
	s := d.peek()
	if s.Phase != PhaseReady {
		d.first(disk)
		return
	}
	if revOf(disk) == revOf(s.Disk) {
		if s.Conflict != nil {
			d.put(func(st *State) { st.Conflict = nil })
		}
		return
	}
	if !d.pending(s) {
		d.adopt(disk)
		return
	}
	if disk != nil && disk.ReadOnly == "" && disk.Text == s.Text {
		d.saved(s.Text, disk.Rev)
		return
	}
	kept := ""
	if s.Conflict != nil {
		kept = s.Conflict.Kept
	}
	d.put(func(st *State) {
		st.Conflict = &Conflict{Disk: disk, Kept: kept}
	})
	if kept != "" {
		d.keepDraft()
	}
}

func revOf(disk *Disk) string {
	if disk == nil {
		return ""
	}
	return disk.Rev
}

func (d *TextDoc) pending(s State) bool {
	return s.Phase == PhaseReady && (s.Conflict != nil || s.Disk == nil || s.Text != s.Disk.Text)
}

func (d *TextDoc) adopt(disk *Disk) {
	s := d.peek()
	if s.Phase == PhaseReady && s.Conflict == nil && !d.pending(s) {
		d.draftsClear()
	}
	d.put(func(st *State) {
		if disk == nil {
			st.Phase = PhaseGone
			st.Text = ""
			st.Disk = nil
		} else {
			st.Phase = PhaseReady
			st.Text = disk.Text
			st.Disk = disk
		}
		st.Conflict = nil
		st.Held = false
		st.Error = ""
		st.Refused = false
		st.Outside++
	})
	if disk == nil || disk.ReadOnly != "" || !d.pending(d.peek()) {
		d.draftsClear()
	}
}

func (d *TextDoc) first(disk *Disk) {
	var draft Draft
	var ok bool
	if d.drafts != nil {
		draft, ok = d.drafts.load(d.slot)
	}
	if !ok || disk == nil || disk.ReadOnly != "" {
		d.adopt(disk)
		return
	}
	if draft.Kept == "" && draft.Text == disk.Text && (draft.Base == "" || draft.Base == disk.Rev) {
		d.adopt(disk)
		return
	}
	same := draft.Base == disk.Rev
	if draft.Base == "" && draft.Kept == "" && draft.Text == disk.Text {
		same = true
	}
	st := State{Phase: PhaseReady, Text: draft.Text, Outside: d.peek().Outside + 1}
	if same {
		cp := *disk
		cp.Text = draft.Text
		st.Disk = &cp
	} else {
		cp := *disk
		cp.Text = ""
		st.Disk = &cp
		st.Conflict = &Conflict{Disk: disk, Kept: draft.Kept}
	}
	if draft.Held == "held" || draft.Held == "restored" {
		st.Held = true
	}
	d.put(func(cur *State) { *cur = st })
	if !same {
		d.keepDraft()
	}
	d.resume()
}

func (d *TextDoc) draftsClear() {
	if d.drafts != nil {
		d.drafts.clear(d.slot)
	}
}

func (d *TextDoc) keepDraft() {
	if d.drafts == nil {
		return
	}
	s := d.peek()
	if s.Phase != PhaseReady || !d.pending(s) {
		if !d.pending(s) {
			d.drafts.clear(d.slot)
		}
		return
	}
	dr := Draft{Text: s.Text, Base: revOf(s.Disk), Held: "", Kept: "", Encoding: ""}
	if s.Held {
		dr.Held = "held"
	}
	if s.Disk != nil {
		dr.Encoding = s.Disk.Encoding
	}
	if s.Conflict != nil {
		dr.Kept = s.Conflict.Kept
	}
	d.drafts.set(d.slot, dr)
}

func (d *TextDoc) resume() {
	d.schedule(0)
}

var ErrRefused = errors.New("refused")

func (d *TextDoc) ReadAgain() {
	if d.writeBusy {
		return
	}
	d.keepDraft()
	if d.readBusy {
		d.readSeq++
		d.readBusy = false
	}
	d.put(func(st *State) { st.Phase = PhaseLoading; st.Error = "" })
	d.refresh()
}

func (d *TextDoc) SetError(err error) {
	msg := ""
	if err != nil {
		msg = err.Error()
	}
	d.put(func(st *State) { st.Error = msg })
}
