package sessions

import (
	"rove-native/internal/kit"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func ungroupedMenu(app *state.App) func(m *ui.Menu) {
	return func(m *ui.Menu) {
		label(m, "newChatNoFolder", func() { feature.OpenNewSession(app, state.NewSessionSeed{Ungrouped: true}) })
		label(m, "newShell", func() {
			background(app, func() error {
				var reply struct {
					TaskID string `json:"taskId"`
				}
				if err := kit.Call(app, 30*time.Second, "task.openScratch", map[string]any{}, &reply); err != nil {
					return err
				}
				return openTab(app, reply.TaskID, "shell")
			})
		})
	}
}

// projectMenu takes the projects in the order the sidebar shows them, which is what move up and down refer to.
func projectMenu(app *state.App, repo, name string, shown func() []string) func(m *ui.Menu) {
	return func(m *ui.Menu) {
		label(m, "newChat", func() { feature.OpenNewSession(app, state.NewSessionSeed{Repo: repo}) })
		m.Separator()
		order := shown()
		at := -1
		for i, r := range order {
			if r == repo {
				at = i
			}
		}
		move := func(key string, to int, side string) {
			if at < 0 || to < 0 || to >= len(order) || to == at {
				return
			}
			label(m, key, func() {
				background(app, func() error {
					err := kit.Call(app, 20*time.Second, "project.move", map[string]any{"repo": repo, "target": order[to], "side": side}, nil)
					if err != nil {
						app.Post(func() { toast(app, "error", fill("sessions.moveFailed", "error", kit.ErrorText(err))) })
					}
					return nil
				})
			})
		}
		move("moveToTop", 0, "before")
		move("moveProjectUp", at-1, "before")
		move("moveProjectDown", at+1, "after")
		label(m, "viewSessions", func() { OpenProject(app, repo) })
		m.Separator()
		label(m, "fieldNotes", func() { openNotes(app, repo) })
		if !strings.HasPrefix(repo, "ssh://") {
			m.Separator()
			m.Item(i18n.T("sessions.forgetProject")).OnClick(func() { forgetProject(app, repo, name) })
		}
	}
}
