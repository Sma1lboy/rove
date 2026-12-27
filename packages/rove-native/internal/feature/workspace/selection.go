package workspace

func (m *Model) activeLeaf(ts *taskState, tab Tab) string {
	if tab.Split == nil {
		return ""
	}
	sig := leafSignature(tab.Split)
	key := ts.taskID + "::" + tab.ID
	if mem, ok := m.leafMem[key]; ok && mem.sig == sig && tab.HasLeaf(mem.leaf) {
		return mem.leaf
	}
	if tab.Split.ActiveLeafID != "" && tab.HasLeaf(tab.Split.ActiveLeafID) {
		return tab.Split.ActiveLeafID
	}
	if ls := tab.Leaves(); len(ls) > 0 {
		return ls[0].ID
	}
	return "leaf-1"
}

func (m *Model) selectTab(ts *taskState, tabID string) {
	if tabID == "" || ts.SelTab.Peek() == tabID {
		return
	}
	t, ok := m.findTab(ts, tabID)
	if !ok {
		return
	}
	ts.SelTab.Set(tabID)
	ts.lastTab = tabID
	leaf := m.activeLeaf(ts, t)
	if ts.SelLeaf.Peek() != leaf {
		ts.SelLeaf.Set(leaf)
	}
	m.reportViewing(ts.taskID, tabID)
	m.notifySelected(ts)
	m.app.Post(func() { m.focusTerminal(ts, t) })
}

func (m *Model) notifySelected(ts *taskState) {
	if m.hooks.TabSelected == nil || m.app.Selected.Peek() != ts.taskID {
		return
	}
	id := ts.SelTab.Peek()
	if id == "" {
		return
	}
	key := ts.taskID + "::" + id
	if m.notified == key {
		return
	}
	m.notified = key
	m.hooks.TabSelected(m.app, ts.taskID, id)
}

func (m *Model) setLeaf(ts *taskState, tab Tab, leaf string) {
	if tab.Split == nil {
		leaf = ""
	} else if leaf != "" && tab.Split != nil {
		m.leafMem[ts.taskID+"::"+tab.ID] = leafMem{sig: leafSignature(tab.Split), leaf: leaf}
	}
	if ts.SelLeaf.Peek() != leaf {
		ts.SelLeaf.Set(leaf)
	}
	if tab.ID == ts.SelTab.Peek() && m.hooks.TerminalFocus != nil && !m.effectiveChatPeek(ts, tab) {
		m.hooks.TerminalFocus(m.app, ts.taskID, tab.ID, leaf)
	}
}

func (m *Model) onTerminalFocus(taskID, tabID, leafID string) {
	if m.app.Selected.Peek() != taskID {
		return
	}
	ts := m.tasks[taskID]
	if ts == nil {
		return
	}
	tab, ok := m.findTab(ts, tabID)
	if !ok || !tab.IsSplit() {
		return
	}
	leaf := leafID
	if leaf == "" {
		leaf = "leaf-1"
	}
	if !tab.HasLeaf(leaf) || ts.SelLeaf.Peek() == leaf {
		return
	}
	m.leafMem[taskID+"::"+tabID] = leafMem{sig: leafSignature(tab.Split), leaf: leaf}
	ts.SelLeaf.Set(leaf)
}

func (m *Model) selected(ts *taskState) (Tab, bool) {
	return m.findTab(ts, ts.SelTab.Peek())
}

func (m *Model) selectedLeaf(ts *taskState, tab Tab) string {
	if tab.Split == nil {
		return ""
	}
	leaf := ts.SelLeaf.Peek()
	if leaf == "" || (len(tab.Leaves()) > 1 && !tab.HasLeaf(leaf)) {
		return m.activeLeaf(ts, tab)
	}
	return leaf
}

func (m *Model) selectedLeafPeek(ts *taskState, tab Tab) string {
	return m.selectedLeaf(ts, tab)
}

func (m *Model) cycleLeaf(ts *taskState, tab Tab, delta int) {
	if !tab.IsSplit() {
		return
	}
	order := splitLeavesOrdered(tab.Split)
	if len(order) == 0 {
		return
	}
	cur := m.selectedLeaf(ts, tab)
	at := 0
	for i, id := range order {
		if id == cur {
			at = i
			break
		}
	}
	next := order[(at+delta+len(order))%len(order)]
	m.setLeaf(ts, tab, next)
}

func (m *Model) focusTerminal(ts *taskState, tab Tab) {
	if m.app.Selected.Peek() != ts.taskID || ts.SelTab.Peek() != tab.ID {
		return
	}
	if m.effectiveChatPeek(ts, tab) {
		return
	}
	if m.hooks.TerminalFocus == nil {
		return
	}
	leaf := m.selectedLeaf(ts, tab)
	m.hooks.TerminalFocus(m.app, ts.taskID, tab.ID, leaf)
}
