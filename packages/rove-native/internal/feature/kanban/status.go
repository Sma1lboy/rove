package kanban

import (
	"context"
	"rove-native/internal/kit"
	"strconv"
	"strings"
	"time"
)

func (m *Model) SetStatus(id int, status string) {
	board, _ := m.ActiveBoard()
	if board == nil || !m.claimIssue(id) {
		return
	}
	repo := board.RepoRoot
	go func() {
		defer m.releaseIssue(id)
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		err := m.do(ctx, "issue.setStatus", map[string]any{"repo": repo, "id": id, "status": status}, &Board{})
		if err != nil {
			m.post(func() {
				kit.Toast(m.ctx, "error", fill("kanban.statusFailed", "id", strconv.Itoa(id), "error", kit.ErrorText(err)))
			})
		}
		m.loadBoards()
	}()
}

func (m *Model) pollBoards() {
	m.post(func() {
		if m.ctx == nil || !m.ctx.WindowHidden().Peek() {
			m.loadBoards()
		}
	})
}

func capital(text string) string {
	if text == "" {
		return ""
	}
	return strings.ToUpper(text[:1]) + text[1:]
}
