package textdoc

func (d *TextDoc) Overwrite() {
	s := d.peek()
	if s.Conflict == nil || d.writeBusy {
		return
	}
	d.stopTimer()
	d.writeBusy = true
	d.readSeq++
	d.send(s.Text, revOf(s.Conflict.Disk))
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
