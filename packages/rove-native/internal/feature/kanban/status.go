package kanban

import (
	"strconv"
	"time"

	"rove-native/internal/kit"
)

func (m *Model) SetStatus(id int, status string) {
	board := m.ActiveBoard()
	if board == nil || !m.claimIssue(id) {
		return
	}
	args := map[string]any{"repo": board.RepoRoot, "id": id, "status": status}
	kit.Go(m.app, 20*time.Second, "issue.setStatus", args, func(_ Board, err error) {
		m.releaseIssue(id)
		if err != nil {
			kit.Toast(m.ctx, "error", fill("kanban.statusFailed", "id", strconv.Itoa(id), "error", kit.ErrorText(err)))
		}
		m.loadBoards()
	})
}

func (m *Model) DropIssue(id int, targetColumn string) {
	idx := m.shownIndex(m.Boards.Peek())
	board := m.ActiveBoard()
	if board == nil || board.ReadError != "" {
		return
	}
	var issue *Issue
	for i := range board.Issues {
		if board.Issues[i].ID == id {
			issue = &board.Issues[i]
			break
		}
	}
	if issue == nil {
		return
	}
	current := IssueColumnKey(*issue, m.TaskExistsMap())
	if current == targetColumn {
		return
	}
	status := m.StatusForColumn(targetColumn)
	if status == issue.Status && !(targetColumn == "backlog" && issue.TaskID != "" && current != "backlog") {
		return
	}
	if !m.claimIssue(id) {
		return
	}
	snapshot := cloneBoards(m.Boards.Peek())
	repo := board.RepoRoot
	linked := issue.TaskID != ""
	wasStatus := issue.Status
	next := cloneBoard(*board)
	unlink := targetColumn == "backlog" && linked
	for i := range next.Issues {
		if next.Issues[i].ID == id {
			next.Issues[i].Status = status
			if unlink {
				next.Issues[i].TaskID = ""
			}
		}
	}
	m.ReplaceBoard(idx, next)
	go func() {
		defer m.app.Post(func() { m.releaseIssue(id) })
		req := func(op string, args any) error {
			return kit.Call(m.app, 20*time.Second, op, args, &Board{})
		}
		var err error
		if unlink {
			err = req("issue.update", map[string]any{"repo": repo, "id": id, "task": "none"})
		}
		if err == nil && wasStatus != status {
			err = req("issue.setStatus", map[string]any{"repo": repo, "id": id, "status": status})
		}
		if err != nil {
			m.app.Post(func() {
				m.Boards.Set(snapshot)
				m.loadBoards()
				kit.Toast(m.ctx, "error", fill("kanban.statusFailed", "id", strconv.Itoa(id), "error", kit.ErrorText(err)))
			})
			return
		}
		m.app.Post(m.loadBoards)
	}()
}

func (m *Model) RequestDelete(issue *Issue) {
	board := m.ActiveBoard()
	if board == nil {
		return
	}
	if issue == nil {
		id := m.Selected.Peek()
		for i := range board.Issues {
			if board.Issues[i].ID == id {
				issue = &board.Issues[i]
				break
			}
		}
	}
	if issue == nil {
		return
	}
	m.deleteRepo = board.RepoRoot
	cp := *issue
	m.DeleteIssue.Set(&cp)
	m.DeleteOpen.Set(true)
}

func (m *Model) ConfirmDelete() {
	ptr := m.DeleteIssue.Peek()
	if ptr == nil {
		return
	}
	issue := *ptr
	key := "delete:" + strconv.Itoa(issue.ID)
	if !m.begin(key) {
		return
	}
	args := map[string]any{"repo": m.deleteRepo, "id": issue.ID}
	kit.Go(m.app, 20*time.Second, "issue.delete", args, func(_ Board, err error) {
		m.end(key)
		if err != nil {
			kit.Toast(m.ctx, "error", fill("kanban.deleteFailed", "id", strconv.Itoa(issue.ID), "error", kit.ErrorText(err)))
			return
		}
		if m.Selected.Peek() == issue.ID {
			m.Selected.Set(0)
		}
		if m.DrawerOpen.Peek() && !m.create && m.issue.ID == issue.ID {
			m.closeDrawer(true)
		}
		m.loadBoards()
	})
}

func (m *Model) loadEvents(taskID string) {
	m.Events.Set(nil)
	m.EventsFor.Set(taskID)
	m.EventsLoaded.Set(taskID == "")
	m.EventsErr.Set("")
	if taskID == "" {
		return
	}
	kit.Go(m.app, 15*time.Second, "task.events", map[string]any{"taskId": taskID}, func(reply struct {
		Events []EventRow `json:"events"`
	}, err error) {
		if m.EventsFor.Peek() != taskID {
			return
		}
		if err != nil {
			m.EventsErr.Set(kit.ErrorText(err))
		}
		m.Events.Set(reply.Events)
		m.EventsLoaded.Set(true)
	})
}
