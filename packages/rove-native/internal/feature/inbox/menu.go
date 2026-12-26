package inbox

import (
	"context"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

var menuKeys = []struct{ id, cap, data string }{
	{"1", "1", "1"}, {"2", "2", "2"}, {"3", "3", "3"}, {"4", "4", "4"}, {"enter", "⏎", "\r"},
}

var selectPane func(app *state.App, taskID, tabID, leafID string)

func SetPaneHook(fn func(app *state.App, taskID, tabID, leafID string)) { selectPane = fn }

func (m *Model) OpenTab(card Card) {
	if card.TaskID == "" {
		return
	}
	m.ClosePeek()
	if card.TabID == "" || selectPane == nil {
		m.app.Select(card.TaskID)
		return
	}
	leaf := ""
	if card.Attention != nil {
		leaf = card.Attention.Pane
	}
	selectPane(m.app, card.TaskID, card.TabID, leaf)
}

func menuBusyKey(taskID, tabID string) string { return "menu:" + taskID + "/" + tabID }

func (m *Model) PressKeysSync(ctx context.Context, taskID, tabID, data string) error {
	stream := taskID + "::" + tabID
	if err := m.do(ctx, "term.attach", map[string]any{"taskId": taskID, "tabId": tabID}, nil); err != nil {
		return err
	}
	defer func() {
		_ = m.do(ctx, "term.detach", map[string]any{"stream": stream}, nil)
	}()
	return m.do(ctx, "term.input", map[string]any{"stream": stream, "data": data}, nil)
}

func (m *Model) pressAsync(taskID, tabID, data string) {
	key := menuBusyKey(taskID, tabID)
	if !m.claim(key) {
		return
	}
	m.setFlag(m.Busy, key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		err := m.PressKeysSync(ctx, taskID, tabID, data)
		m.post(func() {
			m.release(key)
			m.setFlag(m.Busy, key, false)
			if err != nil {
				m.toastNow("error", errorText(err))
			}
		})
	}()
}

func menuView(app *state.App, m *Model, card Card, peek *Peek) {
	busyKey := menuBusyKey(peek.TaskID, peek.TabID)
	meta := theme.Type(func() float64 { return app.Prefs.Get().UIFontSize }).Meta
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Wrap(true), s.Align(s.Center)).Children(func() {
		for _, k := range menuKeys {
			hovered := ui.NewSignal(false)
			ui.Box().Style(
				s.MinWidth(34), s.Height(30), s.Padding(0, 10), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
				s.Cursor(s.CursorPointer), s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				s.Background(func() s.Color {
					if hovered.Get() {
						return app.Palette.Get().Hover
					}
					return app.Palette.Get().Inset
				}),
			).Key("inbox-menu-" + k.id).Role(ui.RoleButton).Label(k.cap).
				Disabled(func() bool { return m.Busy.Get()[busyKey] }).
				OnHover(hovered.Set).
				OnClick(func() { m.pressAsync(peek.TaskID, peek.TabID, k.data) }).Children(func() {
				ui.Text(k.cap).Style(s.FontSize(meta), s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
			})
		}
		linkButton(app, "inbox-open:"+card.Key, i18n.T("inbox.openTab"), func() { m.OpenTab(card) }, nil)
	})
}
