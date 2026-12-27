package textdoc

import (
	"errors"
	"strings"
	"time"
)

func (d *TextDoc) schedule(ask time.Duration) {
	d.stopTimer()
	s := d.peek()
	if d.closed || s.Phase != PhaseReady || s.Conflict != nil || s.Held || (s.Disk != nil && s.Disk.ReadOnly != "") || !d.pending(s) {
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

func (d *TextDoc) SaveNow() {
	if d.closed {
		d.save()
		return
	}
	d.save()
}

func (d *TextDoc) flushSave() {
	s := d.peek()
	if s.Phase != PhaseReady || s.Conflict != nil || s.Held || (s.Disk != nil && s.Disk.ReadOnly != "") || !d.pending(s) {
		return
	}
	text := s.Text
	base := ""
	if s.Disk != nil {
		base = s.Disk.Rev
	}
	if text != "" && !strings.HasPrefix(text, mark) && d.markPrefix == "" {
		text = d.markPrefix + text
	}
	reply, err := d.src.Write(text, base)
	d.post(func() {
		d.applyWrite(reply, err, s.Text, text)
	})
}

func (d *TextDoc) save() {
	if d.writeBusy {
		return
	}
	s := d.peek()
	if s.Phase != PhaseReady || s.Conflict != nil || s.Held || (s.Disk != nil && s.Disk.ReadOnly != "") || !d.pending(s) {
		return
	}
	d.stopTimer()
	d.writeBusy = true
	d.readSeq++
	d.put(func(st *State) { st.Saving = true })
	text := s.Text
	sent := text
	if d.markPrefix != "" && !strings.HasPrefix(sent, mark) {
		sent = d.markPrefix + sent
	}
	base := ""
	if s.Disk != nil {
		base = s.Disk.Rev
	}
	go func() {
		reply, err := d.src.Write(sent, base)
		d.post(func() {
			d.applyWrite(reply, err, text, sent)
		})
	}()
}

func (d *TextDoc) applyWrite(reply WriteReply, err error, text, sent string) {
	d.writeBusy = false
	if d.closed {
		d.put(func(st *State) { st.Saving = false })
		if err == nil && reply.HasConflict {
			d.handleConflict(reply)
			d.keepDraft()
		}
		return
	}
	if err != nil {
		d.put(func(st *State) {
			st.Saving = false
			st.Error = err.Error()
			st.Refused = errors.Is(err, ErrRefused)
		})
		d.keepDraft()
		if !errors.Is(err, ErrRefused) || d.peek().Text == text {
			d.schedule(retryMs * time.Millisecond)
		}
		return
	}
	if reply.HasConflict {
		d.put(func(st *State) { st.Saving = false })
		d.handleConflict(reply)
		d.keepDraft()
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
	if changed {
		d.schedule(0)
	}
	if d.undoReload != nil {
		before := d.undoReload
		d.undoReload = nil
		d.undoReloadTo(before)
	}
}

func (d *TextDoc) handleConflict(reply WriteReply) {
	kept := reply.Kept
	if kept == "" {
		if cur := d.peek().Conflict; cur != nil {
			kept = cur.Kept
		}
	}
	d.put(func(st *State) {
		st.Conflict = &Conflict{Disk: reply.Conflict, Kept: kept}
		st.Error = ""
		st.Refused = false
	})
}
