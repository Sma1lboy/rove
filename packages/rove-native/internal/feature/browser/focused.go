package browser

import (
	"context"
	"time"

	"github.com/egoist/mygo"

	"rove-native/internal/state"
)

func CloseFocusedTab(app *state.App, otherwise func()) {
	onFocusedTab(app, func(m *manager, s *sessionState, t *tabState) { m.closeTab(s, t.id) }, otherwise)
}

func ReloadFocusedTab(app *state.App, hard bool, otherwise func()) {
	onFocusedTab(app, func(m *manager, _ *sessionState, t *tabState) {
		if hard && t.view != nil {
			t.view.Page().ReloadIgnoringCache()
			return
		}
		m.reload(t)
	}, otherwise)
}

func onFocusedTab(app *state.App, act func(*manager, *sessionState, *tabState), otherwise func()) {
	app.Post(func() {
		managersMu.Lock()
		m := managers[app]
		managersMu.Unlock()
		var s *sessionState
		var t *tabState
		if m != nil && app.RightPanel.Peek() == "browser" {
			if s = m.sessions[app.Selected.Peek()]; s != nil {
				t = s.activeTab()
			}
		}
		if t == nil || t.view == nil {
			otherwise()
			return
		}
		go func(page *mygo.Page) {
			ctx, cancel := context.WithTimeout(context.Background(), 500*time.Millisecond)
			defer cancel()
			has, err := page.EvalContext(ctx, "document.hasFocus()")
			app.Post(func() {
				if focused, _ := has.(bool); err == nil && focused {
					act(m, s, t)
					return
				}
				otherwise()
			})
		}(t.view.Page())
	})
}
