package kanban

func (m *Model) Select(id int) {
	m.Selected.Set(id)
}

func (m *Model) OpenDetail(issue Issue) {
	board := m.ActiveBoard()
	if board == nil {
		return
	}
	m.Selected.Set(issue.ID)
	status := issue.Status
	if status == "" {
		status = "open"
	}
	m.openDrawer(board.RepoRoot, issue, false, status)
}

func (m *Model) OpenCreate() {
	board := m.ActiveBoard()
	if board == nil {
		return
	}
	m.Selected.Set(0)
	m.openDrawer(board.RepoRoot, Issue{ID: board.NextID, Status: "open", Created: today()}, true, "open")
}

func (m *Model) openDrawer(repo string, issue Issue, create bool, status string) {
	m.create, m.issue = create, issue
	m.openForm(repo, issue, create)
	m.DrawerErr.Set("")
	m.DrawerBusy.Set(false)
	m.FormStatus.Set(status)
	m.FormEngine.Set(m.defaultEngine())
	m.Picked.Set(nil)
	m.FormPlacement.Set("worktree")
	m.FormJump.Set(false)
	m.loadEvents(issue.TaskID)
	m.DrawerOpen.Set(true)
}

func (m *Model) closeDrawer(clearForm bool) {
	if clearForm {
		delete(m.drafts, m.drawerKey)
	} else {
		m.stashForm()
	}
	m.drawerLive = false
	m.DrawerOpen.Set(false)
	m.DrawerBusy.Set(false)
	m.DrawerErr.Set("")
	if clearForm {
		m.FormTitle.Set("")
		m.FormBody.Set("")
		m.FormStatus.Set("open")
	}
}

func (m *Model) ClearComposerErr() {
	if m.DrawerErr.Peek() != "" {
		m.DrawerErr.Set("")
	}
}
