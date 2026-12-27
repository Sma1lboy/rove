package kanban

import (
	"strconv"
	"strings"
	"time"

	"rove-native/internal/kit"
)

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
	pins      enginePins
}

func (m *Model) captureFields() drawerFields {
	return drawerFields{
		title:     strings.ReplaceAll(strings.TrimSpace(m.FormTitle.Peek()), "\n", " "),
		body:      m.FormBody.Peek(),
		status:    m.FormStatus.Peek(),
		engine:    m.FormEngine.Peek(),
		placement: m.FormPlacement.Peek(),
		jump:      m.FormJump.Peek(),
		pins:      m.pinsFor(m.FormEngine.Peek()),
	}
}

func (m *Model) drawerAction(kind string) {
	if m.DrawerBusy.Peek() {
		return
	}
	repo := m.drawerRepo
	create, issue := m.create, m.issue
	if kind == "commit" && !create && issue.TaskID == "" && issue.Status == "done" {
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
		defer m.app.Post(func() { m.end("drawer") })
		fail := func(err error, key string, kv ...string) {
			m.app.Post(func() {
				m.DrawerBusy.Set(false)
				m.DrawerErr.Set(m.writeFailed(fill(key, append(kv, "error", kit.ErrorText(err))...), err))
			})
		}
		req := func(timeout time.Duration, op string, args any, out any) error {
			return kit.Call(m.app, timeout, op, args, out)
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
				m.app.Post(func() {
					m.closeDrawer(true)
					m.loadBoards()
					if kind == "commit" {
						m.startStory(repo, created, fields)
					}
				})
				return
			}
			m.app.Post(func() { m.closeDrawer(false) })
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
			m.app.Post(func() {
				m.closeDrawer(true)
				m.loadBoards()
			})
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
				m.app.Post(func() {
					kit.Toast(m.ctx, "error", fill("kanban.statusFailed", "id", strconv.Itoa(issue.ID), "error", kit.ErrorText(err)))
				})
			} else {
				saved.Status = fields.status
			}
		}
		if kind == "close" || kind == "save" {
			m.app.Post(func() {
				m.closeDrawer(true)
				m.loadBoards()
			})
			return
		}
		if kind == "commit" {
			m.app.Post(func() {
				m.closeDrawer(true)
				switch {
				case saved.TaskID != "":
					m.OpenTask(saved.TaskID)
					m.loadBoards()
				case saved.Status != "done":
					m.startStory(repo, saved, fields)
				default:
					m.loadBoards()
				}
			})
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

func (m *Model) startStory(repo string, issue Issue, fields drawerFields) {
	engine, placement, jump := fields.engine, fields.placement, fields.jump
	key := "start:" + strconv.Itoa(issue.ID)
	if !m.begin(key) {
		return
	}
	go func() {
		defer m.app.Post(func() { m.end(key) })
		req := func(timeout time.Duration, op string, args any, out any) error {
			return kit.Call(m.app, timeout, op, args, out)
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
			m.app.Post(func() { kit.Toast(m.ctx, "error", kit.ErrorText(err)) })
			return
		}
		var taskID string
		if where == "worktree" {
			args := map[string]any{"repo": repo, "title": drafted.Title, "prompt": drafted.Prompt}
			if engine != "" {
				args["engine"] = engine
			}
			fields.pins.apply(args)
			var started struct {
				TaskID string `json:"taskId"`
			}
			if err := req(60*time.Second, "task.create", args, &started); err != nil {
				m.app.Post(func() { kit.Toast(m.ctx, "error", m.writeFailed(kit.ErrorText(err), err)) })
				m.app.Post(m.loadBoards)
				return
			}
			taskID = started.TaskID
			if taskID != "" {
				var state Board
				if err := req(30*time.Second, "issue.update", map[string]any{"repo": repo, "id": issue.ID, "task": taskID}, &state); err != nil {
					m.app.Post(func() {
						kit.Toast(m.ctx, "error", fill("kanban.linkFailed", "id", strconv.Itoa(issue.ID), "error", kit.ErrorText(err)))
					})
				}
			}
		} else {
			args := map[string]any{"repo": repo, "title": drafted.Title, "prompt": drafted.Prompt}
			if engine != "" {
				args["engine"] = engine
			}
			fields.pins.apply(args)
			var opened struct {
				TaskID string `json:"taskId"`
			}
			if err := req(60*time.Second, "task.openCheckout", args, &opened); err != nil {
				m.app.Post(func() { kit.Toast(m.ctx, "error", m.writeFailed(kit.ErrorText(err), err)) })
				m.app.Post(m.loadBoards)
				return
			}
			taskID = opened.TaskID
			if taskID != "" {
				tab := map[string]any{"taskId": taskID, "kind": "engine", "prompt": drafted.Prompt}
				if engine != "" {
					tab["engine"] = engine
				}
				if err := req(30*time.Second, "tab.new", tab, &map[string]any{}); err != nil {
					m.app.Post(func() { kit.Toast(m.ctx, "error", m.writeFailed(kit.ErrorText(err), err)) })
					m.app.Post(m.loadBoards)
					return
				}
				var state Board
				if err := req(30*time.Second, "issue.setStatus", map[string]any{"repo": repo, "id": issue.ID, "status": "doing"}, &state); err != nil {
					m.app.Post(func() {
						kit.Toast(m.ctx, "error", fill("kanban.statusFailed", "id", strconv.Itoa(issue.ID), "error", kit.ErrorText(err)))
					})
				}
			}
		}
		if taskID != "" {
			m.app.Post(func() { m.rememberPins(engine, fields.pins) })
		}
		if taskID != "" && jump {
			m.app.Post(func() { m.OpenTask(taskID) })
		} else if taskID != "" {
			title := "#" + strconv.Itoa(issue.ID) + " " + issue.Title
			m.app.Post(func() { kit.Toast(m.ctx, "success", fill("kanban.detail.startedBackground", "title", title)) })
		}
		m.app.Post(m.loadBoards)
	}()
}

func (m *Model) writeFailed(text string, err error) string {
	if !kit.Uncertain(err) {
		return text
	}
	m.loadBoards()
	return i18nP("kanban.maybeDone") + " " + text
}
