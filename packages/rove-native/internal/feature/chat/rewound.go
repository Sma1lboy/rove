package chat

import (
	"context"
	"encoding/json"
	"fmt"
	"rove-native/internal/feature/chat/rich"
	"slices"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

// tabRow is what rewind and fork need of the shown session's tab.
type tabRow struct {
	id      string
	own     bool
	rewinds []state.Rewind
}

// ownTab is s's tab id when it is the session's own engine tab, the only place
// rewind and fork apply.
func (m *Model) ownTab(s *session) (string, bool) {
	row := m.Rewind.tabs[s.key()]
	return row.id, row.own
}

func (m *Model) canRewind() bool {
	st := m.Rewind
	st.tabsGen.Get()
	s := m.current()
	if s == nil || m.Past.Get() {
		return false
	}
	_, ok := m.ownTab(s)
	return ok
}

// watchTabRow keeps the shown session's tab row read; call it while building the thread.
func (m *Model) watchTabRow() {
	st := m.Rewind
	if !st.hooked {
		st.hooked = true
		m.app.Client.On("tabs", func(json.RawMessage) {
			m.dispatch(func() {
				if s := m.current(); s != nil {
					m.fetchTabRow(s)
				}
			})
		})
		m.app.Client.OnOpen(func() { m.dispatch(m.cancelAside) })
	}
	fetch := func() {
		if s := m.current(); s != nil {
			if _, ok := st.tabs[s.key()]; !ok {
				m.fetchTabRow(s)
			}
		}
	}
	fetch()
	ui.Watch(func() string {
		m.Entries.Get()
		return m.current().key()
	}, func(string, string) { fetch() })
}

func (m *Model) fetchTabRow(s *session) {
	st := m.Rewind
	key := s.key()
	if st.fetching[key] || !m.app.IsOpen() {
		return
	}
	st.fetching[key] = true
	id, want := s.id, s.tabID
	if want == "" {
		want = s.liveTabID
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var reply struct {
			Tabs []state.Tab `json:"tabs"`
		}
		err := m.do(ctx, "task.tabs", map[string]any{"taskId": id}, &reply)
		m.dispatch(func() {
			delete(st.fetching, key)
			if err != nil {
				return
			}
			row := tabRow{id: want}
			for _, t := range reply.Tabs {
				if t.ID == want || (want == "" && t.Kind == "engine") {
					row = tabRow{id: t.ID, own: t.Kind == "engine" && t.ViewOf == "", rewinds: t.Rewinds}
					break
				}
			}
			st.tabs[key] = row
			st.tabsGen.Set(st.tabsGen.Peek() + 1)
		})
	}()
}

// rewindsAt lists the rewinds drawn above or below e: each goes after the last
// message no newer than it, or above the first one. A nil e is an empty thread.
func (m *Model) rewindsAt(e *Entry, above bool) []state.Rewind {
	s := m.current()
	if s == nil {
		return nil
	}
	row := m.Rewind.tabs[s.key()]
	if !row.own {
		return nil
	}
	if e == nil {
		return row.rewinds
	}
	var out []state.Rewind
	for _, r := range row.rewinds {
		var after *Entry
		for _, b := range slices.Backward(s.baseEntries) {
			if at := stampMillis(b.Timestamp); at != 0 && at <= r.At {
				after = b
				break
			}
		}
		if (above && after == nil && len(s.entries) > 0 && s.entries[0] == e) || (!above && after == e) {
			out = append(out, r)
		}
	}
	return out
}

func rewoundRows(app *state.App, m *Model, e *Entry, above bool) {
	st := m.Rewind
	ui.DynamicOn(func() string {
		st.tabsGen.Get()
		m.Entries.Get()
		var b strings.Builder
		for _, r := range m.rewindsAt(e, above) {
			fmt.Fprintf(&b, "%s:%t:%t;", r.ID, r.Undone, st.flipping[r.ID])
		}
		return b.String()
	}, func(string) {
		for _, r := range m.rewindsAt(e, above) {
			rewoundRow(app, m, r)
		}
	})
}

func rewoundRow(app *state.App, m *Model, r state.Rewind) {
	said := saidMessage{}
	said.text, said.files = rich.SplitRefs(r.Text)
	row, label := "rewind.row", "rewind.undo"
	if r.Undone {
		row, label = "rewind.rowUndone", "rewind.redo"
	}
	line := func() {
		ui.Box().Style(s.Height(1), s.Grow(1), s.Background(func() s.Color { return app.Palette.Get().Line }))
	}
	subtle := s.TextColor(func() s.Color { return app.Palette.Get().Subtle })
	ui.Row().Key("chat-rewound:"+r.ID).Style(s.Width(s.Fill), s.MarginTop(16), s.Gap(8), s.Align(s.Center)).Children(func() {
		line()
		text := fmt.Sprintf(i18n.T(row), quoteOf(said))
		ui.Text(text).Tooltip(quoteOf(said)).Style(s.FontSize(metaSize(app)), s.SingleLine(true), s.MinWidth(0), subtle)
		ui.Text("· "+time.UnixMilli(r.At).Format("15:04")).Style(s.FontSize(metaSize(app)), s.NoShrink(true), subtle)
		kit.Button(app, kit.ButtonProps{
			Key: "chat-rewound-flip:" + r.ID, Label: func() string { return i18n.T(label) }, Height: 24,
			Disabled: func() bool { return m.Rewind.flipping[r.ID] },
			OnClick:  func() { m.flipRewind(r) },
		})
		line()
	})
}

// flipRewind undoes or redoes one recorded rewind.
func (m *Model) flipRewind(r state.Rewind) {
	st := m.Rewind
	s := m.current()
	if s == nil || st.flipping[r.ID] {
		return
	}
	tabID, ok := m.ownTab(s)
	if !ok {
		return
	}
	st.flipping[r.ID] = true
	st.tabsGen.Set(st.tabsGen.Peek() + 1)
	args := map[string]any{"taskId": s.id, "tabId": tabID, "undo": r.ID}
	go func() {
		var reply rewindReply
		err := m.do(context.Background(), "chat.rewind", args, &reply)
		m.dispatch(func() {
			delete(st.flipping, r.ID)
			st.tabsGen.Set(st.tabsGen.Peek() + 1)
			if err != nil {
				m.note("rewind", rewindErrorText(err), "error", 0)
				return
			}
			m.backInComposer(s, reply.Queued, nil)
			m.note("rewind", flippedText(r.Undone, reply), "info", asideTimeout(reply.Aside))
			m.reread(s)
			m.fetchTabRow(s)
		})
	}()
}
