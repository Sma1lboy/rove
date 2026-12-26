package sessions

import (
	"sync"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

var (
	projectMu   sync.Mutex
	projectRepo = map[*state.App]string{}
)

func OpenProject(app *state.App, repo string) {
	projectMu.Lock()
	projectRepo[app] = repo
	projectMu.Unlock()
	app.Page.Set("sessions")
}

func projectOf(app *state.App) string {
	projectMu.Lock()
	defer projectMu.Unlock()
	return projectRepo[app]
}

func projectView(app *state.App, _ *feature.Registry) {
	repo := func() string { return projectOf(app) }
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(24, 24, 16, 24), s.Gap(12),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Text(func() string {
				name := repoLabel(repo())
				if name == "" {
					return i18n.T("sessions.listLabel")
				}
				return name
			}).Role(ui.RoleHeading).Level(1).Style(
				s.FontSize(20), s.FontWeight(s.Semibold), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Box().Style(s.Grow(1))
			ui.Text(func() string { return repo() }).Style(
				s.Font("monospace"), s.FontSize(12), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		})
		items := func() []state.Task {
			cur := repo()
			var out []state.Task
			for _, t := range app.Payload.Get().Tasks {
				if t.Routine || t.Deleting || t.Archived {
					continue
				}
				if cur == "" || t.Repo == cur {
					out = append(out, t)
				}
			}
			return out
		}
		ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			ui.Show(func() bool { return len(items()) > 0 }, func() {
				ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
					ui.Column().Style(s.Width(s.Fill), s.MaxWidth(760), s.Gap(4)).Children(func() {
						for _, task := range items() {
							it := task
							hovered := ui.NewSignal(false)
							ui.Row().Style(
								s.Width(s.Fill), s.Height(40), s.Padding(0, 12), s.Radius(8), s.Gap(10), s.Align(s.Center),
								s.Cursor(s.CursorPointer),
								s.Background(func() s.Color {
									pal := app.Palette.Get()
									if hovered.Get() {
										return pal.Hover
									}
									return s.Transparent
								}),
							).OnHover(hovered.Set).OnClick(func() {
								app.Select(it.ID)
								app.Page.Set("")
							}).Key("project-session:" + it.ID).Role(ui.RoleButton).Label(func() string { return it.Name() }).Children(func() {
								ui.Text(func() string { return it.Name() }).Style(
									s.FontSize(14), s.SingleLine(true), s.Grow(1), s.MinWidth(0),
									s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
								)
								if it.Branch != "" {
									ui.Text(it.Branch).Style(
										s.Font("monospace"), s.FontSize(12), s.SingleLine(true), s.NoShrink(true),
										s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
									)
								}
							})
						}
					})
				})
			}, func() {
				ui.Text(func() string { return i18n.T("sessions.projectEmpty") }).Style(
					s.FontSize(13), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			})
		})
	})
}
