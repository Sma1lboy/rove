package textdoc

import (
	"strings"
)

func (d *TextDoc) Overwrite() {
	s := d.peek()
	if s.Conflict == nil {
		return
	}
	base := ""
	if s.Conflict.Disk != nil {
		base = s.Conflict.Disk.Rev
	}
	if d.writeBusy {
		return
	}
	d.writeBusy = true
	d.put(func(st *State) { st.Saving = true })
	text := s.Text
	sent := text
	if d.markPrefix != "" && !strings.HasPrefix(sent, mark) {
		sent = d.markPrefix + sent
	}
	go func() {
		reply, err := d.src.Write(sent, base)
		d.post(func() {
			if err == nil && !reply.HasConflict {
				savedText := d.peek().Text
				d.saved(savedText, reply.Rev)
				d.put(func(st *State) {
					st.Saving = false
					st.Conflict = nil
					st.Locked = reply.Locked
				})
				if savedText != text {
					d.schedule(0)
				}
				return
			}
			d.applyWrite(reply, err, text, sent)
		})
	}()
}

func (d *TextDoc) KeepMine() {
	s := d.peek()
	if s.Conflict == nil || (s.Conflict.Disk != nil && s.Conflict.Disk.ReadOnly != "") {
		return
	}
	d.put(func(st *State) {
		st.Disk = st.Conflict.Disk
		st.Conflict = nil
		st.Held = true
	})
	d.keepDraft()
}

func (d *TextDoc) Reload() *snapshot {
	s := d.peek()
	if s.Conflict == nil {
		return nil
	}
	before := &snapshot{Text: s.Text, Disk: s.Disk}
	d.adopt(s.Conflict.Disk)
	return before
}

func (d *TextDoc) restoreBefore(before *snapshot, reloaded *Disk) {
	d.put(func(st *State) {
		st.Phase = PhaseReady
		st.Text = before.Text
		st.Disk = before.Disk
		st.Conflict = nil
		if revOf(reloaded) != revOf(before.Disk) {
			st.Conflict = &Conflict{Disk: reloaded}
		}
		st.Held = false
		st.Outside++
	})
	d.keepDraft()
	d.schedule(0)
}

func (d *TextDoc) UndoReload(before *snapshot) {
	if before == nil {
		return
	}
	reloaded := d.peek().Disk
	d.restoreBefore(before, reloaded)
}

func (d *TextDoc) undoReloadTo(before *snapshot) {
	reloaded := d.peek().Disk
	d.restoreBefore(before, reloaded)
}
