package kanban

import (
	"context"
	"rove-native/internal/kit"
	"strconv"
	"strings"
	"time"
)

func (m *Model) Select(id int) {
	m.Selected.Set(id)
}

func (m *Model) OpenDetail(issue Issue) {
	m.Selected.Set(issue.ID)
	cp := issue
	m.DrawerCreate.Set(false)
	m.DrawerIssue.Set(&cp)
	m.DrawerErr.Set("")
	m.DrawerBusy.Set(false)
	repo := ""
	if board, _ := m.ActiveBoard(); board != nil {
		repo = board.RepoRoot
	}
	m.openForm(repo, issue, false)
	if issue.Status == "" {
		m.FormStatus.Set("open")
	} else {
		m.FormStatus.Set(issue.Status)
	}
	if m.FormEngine.Peek() == "" {
		if p := m.Preferred.Peek(); p != "" {
			m.FormEngine.Set(p)
		} else if es := m.Engines.Peek(); len(es) > 0 {
			m.FormEngine.Set(es[0].ID)
		}
	}
	m.FormPlacement.Set("worktree")
	m.FormJump.Set(false)
	m.DrawerOpen.Set(true)
	if issue.TaskID != "" {
		m.loadEvents(issue.TaskID)
	} else {
		m.Events.Set(nil)
		m.EventsFor.Set("")
		m.EventsLoaded.Set(true)
		m.EventsErr.Set("")
	}
}

func (m *Model) OpenCreate() {
	board, _ := m.ActiveBoard()
	if board == nil {
		return
	}
	blank := Issue{ID: board.NextID, Status: "open", Created: today()}
	m.Selected.Set(0)
	m.DrawerCreate.Set(true)
	m.DrawerIssue.Set(&blank)
	m.openForm(board.RepoRoot, blank, true)
	m.DrawerErr.Set("")
	m.DrawerBusy.Set(false)
	if m.FormStatus.Peek() == "" {
		m.FormStatus.Set("open")
	}
	if m.FormEngine.Peek() == "" {
		if p := m.Preferred.Peek(); p != "" {
			m.FormEngine.Set(p)
		} else if es := m.Engines.Peek(); len(es) > 0 {
			m.FormEngine.Set(es[0].ID)
		}
	}
	m.FormPlacement.Set("worktree")
	m.FormJump.Set(false)
	m.DrawerOpen.Set(true)
	m.Events.Set(nil)
	m.EventsFor.Set("")
	m.EventsLoaded.Set(true)
	m.EventsErr.Set("")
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

func (m *Model) SetFormStatus(status string) {
	m.FormStatus.Set(status)
	m.ClearComposerErr()
}

func (m *Model) SetFormEngine(id string) {
	m.FormEngine.Set(id)
	m.ClearComposerErr()
}

func (m *Model) SetFormPlacement(p string) {
	m.FormPlacement.Set(p)
	m.ClearComposerErr()
}

func (m *Model) ToggleJump() {
	m.FormJump.Update(func(old bool) bool { return !old })
}

func (m *Model) SaveOnly() {
	m.drawerAction("save")
}

func (m *Model) CommitDrawer() {
	m.drawerAction("commit")
}

func (m *Model) CloseDrawerRequest() {
	m.drawerAction("close")
}

func (m *Model) UnlinkDrawer() {
	m.drawerAction("unlink")
}

type drawerFields struct {
	title     string
	body      string
	status    string
	engine    string
	placement string
	jump      bool
}

func (m *Model) captureFields() drawerFields {
	return drawerFields{
		title:     strings.ReplaceAll(strings.TrimSpace(m.FormTitle.Peek()), "\n", " "),
		body:      m.FormBody.Peek(),
		status:    m.FormStatus.Peek(),
		engine:    m.FormEngine.Peek(),
		placement: m.FormPlacement.Peek(),
		jump:      m.FormJump.Peek(),
	}
}

func (m *Model) drawerAction(kind string) {
	if m.DrawerBusy.Peek() {
		return
	}
	repo := m.drawerRepo
	create := m.DrawerCreate.Peek()
	var issue Issue
	if ptr := m.DrawerIssue.Peek(); ptr != nil {
		issue = *ptr
	} else if !create {
		return
	}
	if kind == "close" && (create || m.DrawerErr.Peek() != "") {
		m.closeDrawer(false)
		return
	}
	fields := m.captureFields()
	if create && fields.title == "" {
		m.DrawerErr.Set(i18nP("kanban.titleRequired"))
		return
	}
	if !m.begin("drawer") {
		return
	}
	m.DrawerBusy.Set(true)
	m.DrawerErr.Set("")
	go func() {
		defer m.end("drawer")
		fail := func(err error, key string, kv ...string) {
			m.post(func() {
				m.DrawerBusy.Set(false)
				m.DrawerErr.Set(fill(key, append(kv, "error", kit.ErrorText(err))...))
			})
		}
		req := func(timeout time.Duration, op string, args any, out any) error {
			ctx, cancel := context.WithTimeout(context.Background(), timeout)
			defer cancel()
			return m.do(ctx, op, args, out)
		}
		if create {
			if kind == "save" || kind == "commit" {
				var state Board
				err := req(30*time.Second, "issue.create", map[string]any{"repo": repo, "title": fields.title, "body": fields.body}, &state)
				if err != nil {
					fail(err, "kanban.createFailed")
					return
				}
				created := findCreated(state, issue.ID)
				m.post(func() {
					m.closeDrawer(true)
				})
				m.loadBoards()
				if kind == "commit" {
					m.startStory(repo, created, fields.engine, fields.placement, fields.jump)
				}
				return
			}
			m.post(func() { m.closeDrawer(false) })
			return
		}
		if kind == "unlink" {
			if fields.title != "" && fields.title != issue.Title || fields.body != issue.Body {
				patch := map[string]any{"repo": repo, "id": issue.ID}
				if fields.title != "" && fields.title != issue.Title {
					patch["title"] = fields.title
				}
				if fields.body != issue.Body {
					patch["body"] = fields.body
				}
				var state Board
				if err := req(30*time.Second, "issue.update", patch, &state); err != nil {
					fail(err, "kanban.updateFailed", "id", strconv.Itoa(issue.ID))
					return
				}
			}
			var state Board
			if err := req(30*time.Second, "issue.update", map[string]any{"repo": repo, "id": issue.ID, "task": "none"}, &state); err != nil {
				fail(err, "kanban.unlinkFailed", "id", strconv.Itoa(issue.ID))
				return
			}
			m.post(func() { m.closeDrawer(true) })
			m.loadBoards()
			return
		}
		saved := issue
		patch := map[string]any{"repo": repo, "id": issue.ID}
		changed := false
		title := fields.title
		if title == "" {
			title = issue.Title
		}
		if title != issue.Title {
			patch["title"] = title
			saved.Title = title
			changed = true
		}
		if fields.body != issue.Body {
			patch["body"] = fields.body
			saved.Body = fields.body
			changed = true
		}
		if changed {
			var state Board
			if err := req(30*time.Second, "issue.update", patch, &state); err != nil {
				fail(err, "kanban.updateFailed", "id", strconv.Itoa(issue.ID))
				return
			}
		}
		if fields.status != "" && fields.status != issue.Status {
			var state Board
			if err := req(30*time.Second, "issue.setStatus", map[string]any{"repo": repo, "id": issue.ID, "status": fields.status}, &state); err != nil {
				m.post(func() {
					kit.Toast(m.ctx, "error", fill("kanban.statusFailed", "id", strconv.Itoa(issue.ID), "error", kit.ErrorText(err)))
				})
			} else {
				saved.Status = fields.status
			}
		}
		if kind == "close" || kind == "save" {
			m.post(func() { m.closeDrawer(true) })
			m.loadBoards()
			return
		}
		if kind == "commit" {
			m.post(func() { m.closeDrawer(true) })
			switch {
			case saved.TaskID != "":
				m.post(func() { m.OpenTask(saved.TaskID) })
				m.loadBoards()
			case saved.Status != "done":
				m.startStory(repo, saved, fields.engine, fields.placement, fields.jump)
			default:
				m.loadBoards()
			}
			return
		}
	}()
}

func findCreated(state Board, wanted int) Issue {
	for _, entry := range state.Issues {
		if entry.ID == wanted {
			return entry
		}
	}
	var best Issue
	for _, entry := range state.Issues {
		if entry.ID > best.ID {
			best = entry
		}
	}
	return best
}

func (m *Model) startStory(repo string, issue Issue, engine, placement string, jump bool) {
	if !m.begin("start:" + strconv.Itoa(issue.ID)) {
		return
	}
	go func() {
		defer m.end("start:" + strconv.Itoa(issue.ID))
		req := func(timeout time.Duration, op string, args any, out any) error {
			ctx, cancel := context.WithTimeout(context.Background(), timeout)
			defer cancel()
			return m.do(ctx, op, args, out)
		}
		where := "worktree"
		if placement == "project" {
			where = "project"
		}
		var drafted struct {
			Title  string `json:"title"`
			Prompt string `json:"prompt"`
		}
		if err := req(30*time.Second, "issue.prompt", map[string]any{"repo": repo, "id": issue.ID, "where": where}, &drafted); err != nil {
			m.post(func() { kit.Toast(m.ctx, "error", kit.ErrorText(err)) })
			return
		}
		var taskID string
		if where == "worktree" {
			args := map[string]any{"repo": repo, "title": drafted.Title, "prompt": drafted.Prompt}
			if engine != "" {
				args["engine"] = engine
			}
			var started struct {
				TaskID string `json:"taskId"`
			}
			if err := req(60*time.Second, "task.create", args, &started); err != nil {
				m.post(func() { kit.Toast(m.ctx, "error", kit.ErrorText(err)) })
				m.loadBoards()
				return
			}
			taskID = started.TaskID
			if taskID != "" {
				var state Board
				if err := req(30*time.Second, "issue.update", map[string]any{"repo": repo, "id": issue.ID, "task": taskID}, &state); err != nil {
					m.post(func() {
						kit.Toast(m.ctx, "error", fill("kanban.linkFailed", "id", strconv.Itoa(issue.ID), "error", kit.ErrorText(err)))
					})
				}
			}
		} else {
			args := map[string]any{"repo": repo, "title": drafted.Title, "prompt": drafted.Prompt}
			if engine != "" {
				args["engine"] = engine
			}
			var opened struct {
				TaskID string `json:"taskId"`
			}
			if err := req(60*time.Second, "task.openCheckout", args, &opened); err != nil {
				m.post(func() { kit.Toast(m.ctx, "error", kit.ErrorText(err)) })
				m.loadBoards()
				return
			}
			taskID = opened.TaskID
			if taskID != "" {
				tab := map[string]any{"taskId": taskID, "kind": "engine", "prompt": drafted.Prompt}
				if engine != "" {
					tab["engine"] = engine
				}
				if err := req(30*time.Second, "tab.new", tab, &map[string]any{}); err != nil {
					m.post(func() { kit.Toast(m.ctx, "error", kit.ErrorText(err)) })
					m.loadBoards()
					return
				}
				var state Board
				if err := req(30*time.Second, "issue.setStatus", map[string]any{"repo": repo, "id": issue.ID, "status": "doing"}, &state); err != nil {
					m.post(func() {
						kit.Toast(m.ctx, "error", fill("kanban.statusFailed", "id", strconv.Itoa(issue.ID), "error", kit.ErrorText(err)))
					})
				}
			}
		}
		if taskID != "" && jump {
			m.post(func() { m.OpenTask(taskID) })
		} else if taskID != "" {
			title := "#" + strconv.Itoa(issue.ID) + " " + issue.Title
			m.post(func() { kit.Toast(m.ctx, "success", fill("kanban.detail.startedBackground", "title", title)) })
		}
		m.loadBoards()
	}()
}

func (m *Model) DropIssue(id int, targetColumn string) {
	board, idx := m.ActiveBoard()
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
		defer m.releaseIssue(id)
		req := func(op string, args any) error {
			ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			defer cancel()
			return m.do(ctx, op, args, &Board{})
		}
		var err error
		if unlink {
			err = req("issue.update", map[string]any{"repo": repo, "id": id, "task": "none"})
		}
		if err == nil && wasStatus != status {
			err = req("issue.setStatus", map[string]any{"repo": repo, "id": id, "status": status})
		}
		if err != nil {
			m.post(func() {
				m.Boards.Set(snapshot)
				m.loadBoards()
				kit.Toast(m.ctx, "error", fill("kanban.statusFailed", "id", strconv.Itoa(id), "error", kit.ErrorText(err)))
			})
			return
		}
		m.loadBoards()
	}()
}

func (m *Model) RequestDelete(issue *Issue) {
	if issue == nil {
		id := m.Selected.Peek()
		if board, _ := m.ActiveBoard(); board != nil {
			for i := range board.Issues {
				if board.Issues[i].ID == id {
					cp := board.Issues[i]
					issue = &cp
					break
				}
			}
		}
	}
	if issue == nil {
		return
	}
	board, _ := m.ActiveBoard()
	if board == nil {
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
	repo := m.deleteRepo
	if !m.begin("delete:" + strconv.Itoa(issue.ID)) {
		return
	}
	go func() {
		defer m.end("delete:" + strconv.Itoa(issue.ID))
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		err := m.do(ctx, "issue.delete", map[string]any{"repo": repo, "id": issue.ID}, &Board{})
		if err != nil {
			m.post(func() {
				kit.Toast(m.ctx, "error", fill("kanban.deleteFailed", "id", strconv.Itoa(issue.ID), "error", kit.ErrorText(err)))
			})
			return
		}
		m.post(func() {
			if m.Selected.Peek() == issue.ID {
				m.Selected.Set(0)
			}
			if m.DrawerIssue.Peek() != nil && m.DrawerIssue.Peek().ID == issue.ID {
				m.closeDrawer(true)
			}
		})
		m.loadBoards()
	}()
}

func (m *Model) loadEvents(taskID string) {
	if !m.begin("events:" + taskID) {
		return
	}
	m.Events.Set(nil)
	m.EventsFor.Set(taskID)
	m.EventsLoaded.Set(false)
	m.EventsErr.Set("")
	go func() {
		defer m.end("events:" + taskID)
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Events []EventRow `json:"events"`
		}
		err := m.do(ctx, "task.events", map[string]any{"taskId": taskID, "limit": 12}, &reply)
		m.post(func() {
			if m.EventsFor.Peek() != taskID {
				return
			}
			if err != nil {
				m.Events.Set(nil)
				m.EventsErr.Set(kit.ErrorText(err))
				m.EventsLoaded.Set(true)
				return
			}
			m.Events.Set(reply.Events)
			m.EventsLoaded.Set(true)
		})
	}()
}
