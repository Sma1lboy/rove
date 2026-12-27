package kanban

import (
	"slices"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/kit"
	"rove-native/internal/mods"
	"rove-native/internal/state"
)

func View(app *state.App, reg *feature.Registry) {
	m := modelFor(app)
	m.ActiveRepo.Set("")
	m.Selected.Set(0)
	m.Stale.Set(m.BoardsLoaded.Peek() && time.Since(m.loadAt) > boardFresh)
	app.Post(m.Enter)
	if c := ui.Current(); c != nil {
		m.ctx = c
		app.Attach(c)
		m.watchPage(c)
	}
	ui.Dynamic(func() {
		_ = mods.Installed(app, "kanban")
		_ = m.Boards.Get()
		_ = m.BoardsLoaded.Get()
		_ = m.ActiveRepo.Get()
		_ = app.Tasks.Get()
		ui.Column().Style(
			s.Width(s.Fill), s.Height(s.Fill), s.Grow(1), s.MinHeight(0),
			s.Background(func() s.Color { return app.Palette.Get().Paper }),
		).Children(func() {
			header(app, m)
			body(app, m)
		})
	})
	ui.Watch(m.Selected.Get, func(id, _ int) {
		if card, ok := m.cards[id]; ok {
			card.ScrollIntoView(ui.ScrollIntoViewOptions{NearestContainer: true})
		}
	})
	drawerDialog(app, m)
	kit.Confirm(app, kit.ConfirmProps{
		Key: "kanban-delete", Open: m.DeleteOpen, Danger: true, Action: tr("kanban.deleteIssue"), OnConfirm: m.ConfirmDelete,
		Title: func() string {
			if ptr := m.DeleteIssue.Get(); ptr != nil {
				return fill("kanban.confirmDelete.title", "id", itoa(ptr.ID))
			}
			return i18nT("kanban.deleteIssue")
		},
		Body: func() string {
			if ptr := m.DeleteIssue.Get(); ptr != nil {
				return fill("kanban.confirmDelete.body", "title", ptr.Title)
			}
			return ""
		},
	})
	shortcuts(app, m)
}

func (m *Model) watchPage(c *ui.Context) {
	hidden := c.WindowHidden()
	ui.Watch(hidden.Get, func(now, was bool) {
		if was && !now {
			m.loadBoards()
		}
	})
	stop := make(chan struct{})
	ui.OnCleanup(func() { close(stop) })
	go func() {
		tick := time.NewTicker(pollEvery)
		defer tick.Stop()
		for {
			select {
			case <-stop:
				return
			case <-tick.C:
				m.app.Post(func() {
					if !hidden.Peek() {
						m.loadBoards()
					}
				})
			}
		}
	}()
}

func header(app *state.App, m *Model) {
	board := m.ActiveBoard()
	note := ""
	if board != nil && len(board.Issues) == 0 && board.ReadError == "" {
		note = "kanban.empty"
	}
	pageHead(app, tr("kanban.title"), func() string {
		if note == "" {
			return ""
		}
		return i18nT(note)
	}, func() {
		if board != nil {
			var repos []string
			for _, b := range m.Boards.Peek() {
				repos = append(repos, b.RepoRoot)
			}
			projectPick(app, "kanban-repo", board.RepoRoot, repos, m.SetActiveRepo)
		}
		kit.Button(app, kit.ButtonProps{
			Key: "kanban-new", Label: tr("kanban.newCard"), Icon: "add", Height: 32, Tone: kit.Primary,
			Disabled: func() bool { return board == nil }, OnClick: m.OpenCreate,
		})
	})
}

func body(app *state.App, m *Model) {
	if !mods.Installed(app, "kanban") {
		kit.Empty(app, kit.EmptyProps{Message: fill("kanban.pageOff", "name", i18nP("kanban.title"))})
		return
	}
	if !m.BoardsLoaded.Get() {
		pendingCards(app)
		return
	}
	board := m.ActiveBoard()
	if board == nil {
		kit.Empty(app, kit.EmptyProps{Message: i18nT("kanban.noRepos")})
		return
	}
	if board.ReadError != "" {
		loadFailed(app, "kanban-retry", board.ReadError, m.loadBoards)
		return
	}
	lanes(app, m, board)
}

func shortcuts(app *state.App, m *Model) {
	blocked := func() bool { return m.DrawerOpen.Peek() || m.DeleteOpen.Peek() }
	on := func(mods ui.Modifiers, key ui.Key, run func()) {
		ui.Shortcut(mods, key, func() {
			if !blocked() {
				run()
			}
		})
	}
	leave := func() { app.Page.Set("") }
	on(0, ui.KeyEscape, leave)
	on(0, ui.KeyQ, leave)
	on(0, ui.KeyTab, func() { m.cycleRepo(1) })
	on(ui.Shift, ui.KeyTab, func() { m.cycleRepo(-1) })
	move := func(dir string) func() {
		return func() {
			board := m.ActiveBoard()
			if board == nil {
				return
			}
			cols := ColumnsFor(*board, m.TaskGroupMap(), m.TaskExistsMap())
			empty := !slices.ContainsFunc(cols, func(c Column) bool { return len(c.Issues) > 0 })
			if empty && (dir == "left" || dir == "right") {
				delta := 1
				if dir == "left" {
					delta = -1
				}
				m.cycleRepo(delta)
				return
			}
			if next := MoveSelection(cols, m.Selected.Peek(), dir); next != 0 {
				m.Select(next)
			}
		}
	}
	on(0, ui.KeyDown, move("down"))
	on(0, ui.KeyUp, move("up"))
	on(0, ui.KeyRight, move("right"))
	on(0, ui.KeyLeft, move("left"))
	on(0, ui.KeyL, move("right"))
	on(0, ui.KeyH, move("left"))
	on(0, ui.KeyEnter, func() {
		if board := m.ActiveBoard(); board != nil {
			for _, issue := range board.Issues {
				if issue.ID == m.Selected.Peek() {
					m.OpenDetail(issue)
					return
				}
			}
		}
	})
	on(0, ui.KeyN, m.OpenCreate)
	on(0, ui.KeyD, func() { m.RequestDelete(nil) })
	on(0, ui.KeyR, m.loadBoards)
}

func (m *Model) cycleRepo(delta int) {
	boards := m.Boards.Peek()
	if cur := m.shownIndex(boards); cur >= 0 {
		m.SetActiveRepo(boards[(cur+delta+len(boards))%len(boards)].RepoRoot)
	}
}
