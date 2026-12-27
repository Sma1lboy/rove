package chat

import (
	"context"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

// waitingItem is a message the agent has not taken yet: one Rove holds (id),
// or one typed into the engine mid-turn (no id).
type waitingItem struct {
	id      string
	key     string
	text    string
	sending bool
}

func (m *Model) waitingItems() []waitingItem {
	s := m.current()
	lv := m.Live.Get()
	_ = m.Entries.Get()
	if s == nil {
		return nil
	}
	var out []waitingItem
	held := map[string]bool{}
	if lv.Live != nil {
		for _, f := range lv.Live.FollowUps {
			held[f.ID] = true
			out = append(out, waitingItem{id: f.ID, key: f.ID, text: f.Text, sending: f.Sending})
		}
	}
	for _, p := range s.pending {
		if p.waits && !p.sending && !p.Failed && !held[p.followUp] {
			out = append(out, waitingItem{key: p.Key, text: p.Text.Peek()})
		}
	}
	return out
}

func (m *Model) liveControl(op string, args map[string]any, done func()) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		err := m.do(ctx, op, args, nil)
		m.dispatch(func() {
			if err != nil {
				kit.Toast(m.ctx, "", kit.ErrorText(err))
				return
			}
			if done != nil {
				done()
			}
		})
	}()
}

func (m *Model) sendWaitingNow(item waitingItem) {
	s := m.current()
	if s == nil || s.liveTabID == "" {
		return
	}
	args := map[string]any{"taskId": s.id, "tabId": s.liveTabID}
	if item.id != "" {
		args["followUp"] = item.id
	}
	m.liveControl("tab.interrupt", args, nil)
}

func (m *Model) cancelWaiting(item waitingItem, edit bool) {
	s := m.current()
	if s == nil || s.liveTabID == "" || item.id == "" {
		return
	}
	args := map[string]any{"id": item.id, "taskId": s.id, "tabId": s.liveTabID, "followUp": true}
	m.liveControl("queue.cancel", args, func() {
		keep := s.pending[:0]
		for _, p := range s.pending {
			if p.followUp != item.id {
				keep = append(keep, p)
			}
		}
		s.pending = keep
		if edit {
			m.backToBox(s, item.text)
		}
		m.rebuild(s)
		m.publish(s)
		m.persistChat()
	})
}

func waitingTray(app *state.App, m *Model) {
	var items []waitingItem
	ui.DynamicOn(func() string {
		items = m.waitingItems()
		var b strings.Builder
		for _, w := range items {
			b.WriteString(w.key + "\x00" + w.text)
			if w.sending {
				b.WriteByte('s')
			}
			b.WriteByte(1)
		}
		return b.String()
	}, func(string) {
		if len(items) == 0 {
			return
		}
		small := func(labelKey, key string, run func()) {
			kit.Button(app, kit.ButtonProps{Key: key, Label: func() string { return i18n.T(labelKey) }, Height: 24, OnClick: run})
		}
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center)).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.MaxWidth(768), s.Padding(4, 12), s.Gap(4)).Children(func() {
				ui.Text(func() string { return i18n.T("chat.waiting") }).Style(
					s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
				for _, item := range items {
					w := item
					ui.Row().Key("chat-waiting:"+w.key).Style(s.Width(s.Fill), s.Gap(4), s.Align(s.Center)).Children(func() {
						ui.Text(w.text).Style(
							s.FontSize(metaSize(app)), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						)
						if w.sending {
							return
						}
						small("chat.sendNow", "chat-waiting-now:"+w.key, func() { m.sendWaitingNow(w) })
						if w.id != "" {
							small("chat.edit", "chat-waiting-edit:"+w.key, func() { m.cancelWaiting(w, true) })
							small("chat.remove", "chat-waiting-remove:"+w.key, func() { m.cancelWaiting(w, false) })
						}
					})
				}
			})
		})
	})
}
