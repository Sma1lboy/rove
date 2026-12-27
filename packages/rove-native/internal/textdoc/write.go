package textdoc

import (
	"errors"
	"strings"
	"time"
)

func (d *TextDoc) schedule(ask time.Duration) {
	d.stopTimer()
	s := d.peek()
	if s.Phase != PhaseReady || s.Conflict != nil || s.Held || (s.Disk != nil && s.Disk.ReadOnly != "") || !d.pending(s) {
		return
	}
	if ask == 0 {
		if len(s.Text) > saveLongChars {
			ask = saveLongAfterMs * time.Millisecond
		} else {
			ask = saveAfterMs * time.Millisecond
		}
	}
	gen := d.timerGen
	d.timer = time.AfterFunc(ask, func() {
		d.post(func() {
			if gen != d.timerGen {
				return
			}
			d.timer = nil
			d.save()
		})
	})
}

func (d *TextDoc) Edit(text string) {
	s := d.peek()
	if s.Phase != PhaseReady || text == s.Text {
		return
	}
	d.put(func(st *State) {
		st.Text = text
		st.Held = false
	})
	d.keepDraft()
	d.schedule(0)
}

func (d *TextDoc) saved(text, rev string) {
	d.sent = nil
	var enc string
	s := d.peek()
	if s.Conflict != nil && s.Conflict.Disk != nil {
		enc = s.Conflict.Disk.Encoding
	} else if s.Disk != nil {
		enc = s.Disk.Encoding
	}
	disk := &Disk{Text: text, Rev: rev, Encoding: enc}
	d.put(func(st *State) {
		st.Disk = disk
		if st.Conflict != nil && st.Conflict.Disk != nil {
			st.Disk.Path = st.Conflict.Disk.Path
		}
		st.Conflict = nil
		st.Held = false
		st.Error = ""
		st.Refused = false
	})
	d.keepDraft()
	if !d.pending(d.peek()) {
		d.draftsClear()
	}
}

func (d *TextDoc) SaveNow() { d.save() }

func (d *TextDoc) Settle(fn func()) {
	d.save()
	if !d.writeBusy {
		fn()
		return
	}
	d.waiting = append(d.waiting, fn)
}

func (d *TextDoc) save() {
	if d.writeBusy || d.handedOver {
		return
	}
	s := d.peek()
	if s.Phase != PhaseReady || s.Conflict != nil || s.Held || (s.Disk != nil && s.Disk.ReadOnly != "") || !d.pending(s) {
		return
	}
	d.stopTimer()
	d.writeBusy = true
	d.readSeq++
	d.send(s.Text, revOf(s.Disk))
}

// send writes text over the file at revision base.
func (d *TextDoc) send(text, base string) {
	d.put(func(st *State) { st.Saving = true })
	before := d.sent
	d.sent = &text
	out := text
	if d.markPrefix != "" && !strings.HasPrefix(out, mark) {
		out = d.markPrefix + out
	}
	go func() {
		reply, err := d.src.Write(out, base)
		d.post(func() { d.applyWrite(reply, err, text, before) })
	}()
}

func (d *TextDoc) applyWrite(reply WriteReply, err error, text string, before *string) {
	d.finishWrite(reply, err, text, before)
	if undo := d.undoReload; undo != nil {
		d.undoReload = nil
		d.UndoReload(undo)
	}
	if !d.writeBusy {
		waiting := d.waiting
		d.waiting = nil
		for _, fn := range waiting {
			fn()
		}
	}
}

func (d *TextDoc) finishWrite(reply WriteReply, err error, text string, before *string) {
	d.writeBusy = false
	if err != nil {
		if errors.Is(err, ErrRefused) {
			d.sent = before
		}
		d.put(func(st *State) {
			st.Saving = false
			st.Error = err.Error()
			st.Refused = errors.Is(err, ErrRefused)
		})
		d.keepDraft()
		if !errors.Is(err, ErrRefused) || d.peek().Text != text {
			d.schedule(retryMs * time.Millisecond)
		}
		return
	}
	if reply.HasConflict {
		d.sent = before
		d.put(func(st *State) { st.Saving = false })
		kept := reply.Kept
		if c := d.peek().Conflict; kept == "" && c != nil {
			kept = c.Kept
		}
		d.meet(d.unmarked(reply.Conflict), before, kept)
		return
	}
	wasText := d.peek().Text
	changed := wasText != text
	d.saved(text, reply.Rev)
	d.put(func(st *State) {
		st.Saving = false
		st.Locked = reply.Locked
		if changed {
			st.Outside++
		}
	})
	if reply.Locked && !d.toldLocked && d.OnLocked != nil {
		d.toldLocked = true
		d.OnLocked()
	}
	if changed {
		d.schedule(0)
	}
}
