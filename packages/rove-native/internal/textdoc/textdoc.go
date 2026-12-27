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
	Unstored bool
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
	timer      *time.Timer
	pollTimer  *time.Timer
	timerGen   int
	readSeq    int
	writeBusy  bool
	readBusy   bool
	markPrefix string
	sent       *string // text a write is carrying, or may have landed
	undoReload *snapshot
	handedOver bool
	toldLocked bool
	OnLocked   func()
	waiting    []func()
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
	d.visible = on
	if on {
		d.refresh()
		d.armPoll()
	} else {
		d.stopPoll()
	}
}

func (d *TextDoc) armPoll() {
	if d.pollTimer != nil || !d.visible {
		return
	}
	d.pollTimer = time.AfterFunc(pollMs*time.Millisecond, func() {
		d.post(func() {
			d.pollTimer = nil
			if !d.visible {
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
	if d.readBusy || d.writeBusy {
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
			if d.readSeq != seq {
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
	switch {
	case s.Phase != PhaseReady:
		d.first(disk)
	case revOf(disk) == revOf(s.Disk):
		if s.Conflict != nil {
			d.put(func(st *State) { st.Conflict = nil })
		}
		d.resume()
	case !d.pending(s) && !isSent(disk, d.sent):
		d.adopt(disk)
	default:
		kept := ""
		if s.Conflict != nil {
			kept = s.Conflict.Kept
		}
		d.meet(disk, d.sent, kept)
	}
}

// meet settles unsaved text against a file that changed under it: a file
// already holding it (or what was being written) is saved, else a conflict.
func (d *TextDoc) meet(disk *Disk, sent *string, kept string) {
	if kept == "" && disk != nil && disk.ReadOnly == "" && (disk.Text == d.peek().Text || isSent(disk, sent)) {
		d.saved(disk.Text, disk.Rev)
		d.resume()
		return
	}
	d.put(func(st *State) {
		st.Conflict = &Conflict{Disk: disk, Kept: kept}
		st.Error = ""
		st.Refused = false
	})
	d.sent = nil
	d.keepDraft()
}

func isSent(disk *Disk, sent *string) bool {
	return disk != nil && sent != nil && disk.ReadOnly == "" && disk.Text == *sent
}

func revOf(disk *Disk) string {
	if disk == nil {
		return ""
	}
	return disk.Rev
}

// crossing reports text that left the disk's copy behind while a write of
// something else is out.
func (d *TextDoc) crossing(s State) bool {
	return s.Phase == PhaseReady && d.sent != nil && s.Text != *d.sent
}

func (d *TextDoc) pending(s State) bool {
	return s.Phase == PhaseReady && (s.Conflict != nil || s.Disk == nil || s.Text != s.Disk.Text || d.crossing(s))
}

func (d *TextDoc) adopt(disk *Disk) {
	d.sent = nil
	d.draftsClear()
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
}

// first shows what was read, under the draft an earlier run left if any:
// a deleted or changed file makes that draft a conflict, never drops it.
func (d *TextDoc) first(disk *Disk) {
	var draft Draft
	var ok bool
	if d.drafts != nil {
		draft, ok = d.drafts.load(d.slot)
	}
	shown := disk != nil && disk.ReadOnly == ""
	if !ok || (draft.Kept == "" && shown && disk.Text == draft.Text && (!draft.Sending || draft.Base != disk.Rev)) {
		d.adopt(disk)
		return
	}
	var sent *string
	if draft.Sending {
		sent = &draft.Sent
	}
	landed := isSent(disk, sent)
	d.sent = sent
	if landed {
		d.sent = nil
	}
	same := landed || draft.Base == revOf(disk)
	st := State{Phase: PhaseReady, Text: draft.Text, Disk: disk, Outside: d.peek().Outside + 1}
	if !same {
		st.Disk = nil
		if draft.Base != "" {
			st.Disk = &Disk{Rev: draft.Base, Encoding: draft.Encoding}
		}
		st.Conflict = &Conflict{Disk: disk, Kept: draft.Kept}
	}
	// A draft of a file that was never there is not written back unasked.
	st.Held = draft.Held == "held" || (draft.Held == "restored" && draft.Base == "") || (same && disk == nil)
	d.put(func(cur *State) { *cur = st })
	if !same {
		d.sent = nil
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
	if s.Phase != PhaseReady {
		return
	}
	if !d.pending(s) {
		d.drafts.clear(d.slot)
		d.stored(true)
		return
	}
	dr := Draft{Text: s.Text, Base: revOf(s.Disk)}
	if s.Held {
		dr.Held = "held"
	}
	if s.Disk != nil {
		dr.Encoding = s.Disk.Encoding
	}
	if s.Conflict != nil {
		dr.Kept = s.Conflict.Kept
	}
	if d.crossing(s) {
		dr.Sent, dr.Sending = *d.sent, true
	}
	d.stored(d.drafts.set(d.slot, dr))
}

func (d *TextDoc) stored(ok bool) {
	if d.peek().Unstored == ok {
		d.put(func(st *State) { st.Unstored = !ok })
	}
}

func (d *TextDoc) HandOver() {
	d.keepDraft()
	d.stopTimer()
	d.drafts = nil
	d.handedOver = true
}

func (d *TextDoc) resume() {
	if d.timer == nil {
		d.schedule(0)
	}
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
