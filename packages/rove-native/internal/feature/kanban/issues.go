package kanban

import (
	"strconv"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/kit"
	"rove-native/internal/mods"
	"rove-native/internal/state"
)

func IssuesView(app *state.App, reg *feature.Registry) {
	m := issuesModelFor(app)
	m.reset()
	if c := ui.Current(); c != nil {
		m.ctx = c
		app.Attach(c)
	}
	app.Post(m.loadRepos)
	ui.Column().Style(
		s.Width(s.Fill), s.Height(s.Fill), s.Grow(1), s.MinHeight(0), s.Align(s.Center),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.MaxWidth(1216), s.Grow(1), s.MinHeight(0)).Children(func() {
			issuesHeader(app, m)
			ui.Dynamic(func() { issuesBody(app, m) })
		})
	})
	ui.Watch(func() int { return len(app.Tasks.Get()) }, func(n, prev int) {
		if n != prev {
			app.Post(m.loadRepos)
		}
	})
	ui.Watch(m.Cursor.Get, func(i, _ int) {
		if row, ok := m.rows[i]; ok {
			row.ScrollIntoView(ui.ScrollIntoViewOptions{NearestContainer: true})
		}
	})
	issuesShortcuts(app, m)
}

func issuesHeader(app *state.App, m *IssuesModel) {
	note := func() string {
		repo := m.Repo.Get()
		var parts []string
		switch {
		case repo == "":
			parts = append(parts, i18nT("issues.noRepo"))
		case len(m.Repos.Get()) <= 1:
			parts = append(parts, projectLabel(repo, m.Repos.Get()))
		}
		if m.Mine.Get() {
			parts = append(parts, i18nT("issues.assignedFilter"))
		}
		return strings.Join(parts, " · ")
	}
	pageHead(app, tr("issues.title"), note, func() {
		ui.Dynamic(func() {
			if repos := m.Repos.Get(); len(repos) > 1 {
				projectPick(app, "issues-repo", m.Repo.Get(), repos, m.SetRepo)
			}
		})
		ui.Dynamic(func() {
			kit.Segmented(app, "issues-source", m.Source.Get(), []kit.Pick{
				{Value: "issues", Label: tr("issues.sourceIssues")},
				{Value: "reviews", Label: tr("issues.sourceReviews")},
			}, m.SetSource)
		})
	})
}

func issuesBody(app *state.App, m *IssuesModel) {
	clear(m.rows)
	if !mods.Installed(app, "issues") {
		kit.Empty(app, kit.EmptyProps{Message: fill("kanban.pageOff", "name", i18nP("issues.title"))})
		return
	}
	if m.Source.Get() == "reviews" {
		issuesReviews(app, m)
		return
	}
	if !m.Loaded.Get() {
		pendingCards(app)
		return
	}
	items, err := m.Items.Get(), m.Err.Get()
	if err != "" {
		loadFailed(app, "issues-retry", issuesErrorHint(err), func() { m.Reload(true) })
		if len(items) == 0 {
			return
		}
	}
	if m.Repo.Get() == "" {
		kit.Empty(app, kit.EmptyProps{Message: i18nT("issues.noWorkspace")})
		return
	}
	if len(items) == 0 {
		if m.Mine.Get() {
			kit.Empty(app, kit.EmptyProps{Message: i18nT("issues.noneMine"), Key: "issues-show-all", RetryLabel: func() string { return i18nP("issues.showAll") }, Retry: m.ToggleMine})
		} else {
			kit.Empty(app, kit.EmptyProps{Message: i18nT("issues.empty")})
		}
		return
	}
	links := m.Links.Get()
	rowList(app, func() {
		for i, item := range items {
			sub := []string{"#" + strconv.Itoa(item.Number)}
			if item.Author != "" {
				sub = append(sub, item.Author)
			}
			sub = append(sub, item.Labels[:min(2, len(item.Labels))]...)
			line := strings.Join(sub, " · ")
			if linked := links[item.Number]; linked != "" {
				line += "  " + fill("issues.linkedChip", "title", m.sessionTitle(linked))
			}
			row := issueRow(app, m, i, "issues-row:"+strconv.Itoa(item.Number), item.Title, line, updatedAge(item.UpdatedAt), nil)
			row.Role(ui.RoleButton).OnClick(func() {
				if m.Cursor.Peek() == i {
					m.StartWork(item)
				} else {
					m.Cursor.Set(i)
				}
			})
		}
		ui.Show(func() bool { return m.Notice.Get() != "" }, func() { muted(app, m.Notice.Get) }, func() {})
	})
}

func rowList(app *state.App, rows func()) {
	ui.ScrollView().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(0, 24, 16, 24),
		s.Opacity(func() float32 {
			m := issuesModelFor(app)
			if m.Stale.Get() && m.Source.Get() == "issues" {
				return 0.5
			}
			return 1
		}),
		s.Blur(func() float32 {
			m := issuesModelFor(app)
			if m.Stale.Get() && m.Source.Get() == "issues" {
				return 1.5
			}
			return 0
		}),
	).Children(rows)
}

func issueRow(app *state.App, m *IssuesModel, i int, key, title, sub, age string, action func()) ui.Element {
	sz := kit.Type(app)
	hovered := ui.NewSignal(false)
	mutedInk := func() s.Color { return app.Palette.Get().Muted }
	row := ui.Row().Style(
		s.Width(s.Fill), s.Padding(8), s.Radius(8), s.Gap(8), s.Align(s.Center), s.Cursor(s.CursorPointer), s.NoShrink(true),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if m.Cursor.Get() == i {
				return p.Menu
			}
			if hovered.Get() {
				return p.Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).Key(key).Label(kit.Fixed(title))
	m.rows[i] = row
	row.Children(func() {
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Text(title).Style(
					s.FontSize(sz.Body), s.FontWeight(s.Medium), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				if age != "" {
					ui.Text(age).Style(s.FontSize(sz.Meta), s.SingleLine(true), s.TextColor(mutedInk))
				}
			})
			ui.Text(sub).Style(s.FontSize(sz.Meta), s.SingleLine(true), s.TextColor(mutedInk))
		})
		if action != nil {
			action()
		}
	})
	return row
}

func issuesErrorHint(message string) string {
	code, _, _ := strings.Cut(message, ": ")
	switch code {
	case "no-remote":
		return i18nP("issues.errorHint.noRemote")
	case "gh-missing":
		return i18nP("issues.errorHint.ghMissing")
	case "auth":
		return i18nP("issues.errorHint.auth")
	}
	return message
}

func issuesShortcuts(app *state.App, m *IssuesModel) {
	leave := func() { app.Page.Set("") }
	move := func(delta int) func() {
		return func() {
			if n := m.rowCount(); n > 0 {
				m.Cursor.Set(max(0, min(n-1, m.Cursor.Peek()+delta)))
			}
		}
	}
	cycle := func(delta int) func() {
		return func() {
			repos := m.Repos.Peek()
			if m.Source.Peek() == "issues" && len(repos) > 1 {
				cur := max(0, repoIndex(repos, m.Repo.Peek()))
				m.SetRepo(repos[(cur+delta+len(repos))%len(repos)])
			}
		}
	}
	ui.Shortcut(0, ui.KeyEscape, leave)
	ui.Shortcut(0, ui.KeyQ, leave)
	ui.Shortcut(0, ui.KeyDown, move(1))
	ui.Shortcut(0, ui.KeyUp, move(-1))
	ui.Shortcut(0, ui.KeyJ, move(1))
	ui.Shortcut(0, ui.KeyK, move(-1))
	ui.Shortcut(0, ui.KeyEnter, m.StartSelected)
	ui.Shortcut(0, ui.KeyR, func() { m.Reload(true) })
	ui.Shortcut(0, ui.KeyA, func() {
		if m.Source.Peek() == "issues" {
			m.ToggleMine()
		}
	})
	ui.Shortcut(0, ui.KeyTab, cycle(1))
	ui.Shortcut(ui.Shift, ui.KeyTab, cycle(-1))
}

func nowMillis() int64 { return time.Now().UnixMilli() }

func updatedAge(stamp string) string {
	t, err := time.Parse(time.RFC3339, stamp)
	if err != nil {
		return ""
	}
	return kit.Age(float64(nowMillis() - t.UnixMilli()))
}
