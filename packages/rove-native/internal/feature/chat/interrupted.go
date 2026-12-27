package chat

import (
	"cmp"
	"context"
	"fmt"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const resumeClaim = 3 * time.Minute

func (m *Model) interruptedRow() (state.Attention, bool) {
	rows := m.app.Payload.Get().Attention
	m.Live.Get()
	m.Entries.Get()
	session := m.current()
	if session == nil {
		return state.Attention{}, false
	}
	tab := cmp.Or(session.tabID, session.liveTabID)
	for _, r := range rows {
		if r.Interrupted != nil && r.TaskID == session.id && r.TabID == tab {
			return r, true
		}
	}
	return state.Attention{}, false
}

func resuming(r state.Attention) bool {
	return time.Since(time.UnixMilli(int64(r.Interrupted.ResumingAt))) < resumeClaim
}

func interruptedText(r state.Attention) string {
	it := r.Interrupted
	if it.Needs != nil && !resuming(r) {
		if *it.Needs == "" {
			return i18n.T("rewind.interruptedNotReady")
		}
		return fmt.Sprintf(i18n.T("rewind.interruptedMenu"), *it.Needs)
	}
	at := time.UnixMilli(int64(it.StoppedAt))
	layout := "15:04"
	if time.Since(at) >= 12*time.Hour {
		layout = "1/2 15:04"
	}
	key := "rewind.interruptedExit"
	if it.Reason == "restart" {
		key = "rewind.interruptedRestart"
	}
	return fmt.Sprintf(i18n.T(key), at.Format(layout))
}

// interruptedNotice offers to go on with a turn a restart or a crash cut off.
func interruptedNotice(app *state.App, m *Model) {
	busy := ui.NewSignal(false)
	ui.Show(func() bool { _, ok := m.interruptedRow(); return ok }, func() {
		ui.Row().Key("chat-interrupted").Style(
			s.Width(s.Fill), s.MaxWidth(784), s.Margin(4), s.Padding(8, 12), s.Gap(8), s.Align(s.Center), s.Radius(8),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
		).Children(func() {
			ui.Text(func() string {
				r, ok := m.interruptedRow()
				if !ok {
					return ""
				}
				return interruptedText(r)
			}).Style(
				s.FontSize(metaSize(app)), s.Grow(1), s.MinWidth(0), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			held := func() bool {
				r, ok := m.interruptedRow()
				return busy.Get() || (ok && resuming(r))
			}
			accent := s.TextColor(func() s.Color { return app.Palette.Get().Accent })
			ui.Button(func() string {
				if held() {
					return i18n.T("rewind.continuing")
				}
				return i18n.T("rewind.continue")
			}).Key("chat-resume").Disabled(held).OnClick(func() {
				if r, ok := m.interruptedRow(); ok {
					m.resumeTurn(r, busy)
				}
			}).Style(s.Height(22), s.Padding(0, 4), s.BorderWidth(0), s.Background(s.Transparent), s.NoShrink(true), s.FontSize(metaSize(app)), accent)
			ui.Show(func() bool { return !held() }, func() {
				ui.Button(i18n.T("rewind.dismiss")).Key("chat-resume-dismiss").OnClick(func() {
					if r, ok := m.interruptedRow(); ok {
						m.dismissInterrupted(r)
					}
				}).Style(s.Height(22), s.Padding(0, 4), s.BorderWidth(0), s.Background(s.Transparent), s.NoShrink(true), s.FontSize(metaSize(app)), accent)
			}, func() {})
		})
	}, func() {})
}

func (m *Model) resumeTurn(r state.Attention, busy *ui.Signal[bool]) {
	busy.Set(true)
	args := map[string]any{"taskId": r.TaskID, "tabId": r.TabID}
	go func() {
		var reply struct {
			Results []struct {
				Status string `json:"status"`
				Error  string `json:"error"`
				Code   string `json:"code"`
			} `json:"results"`
		}
		err := m.do(context.Background(), "task.resumeInterrupted", args, &reply)
		m.dispatch(func() {
			busy.Set(false)
			if err != nil {
				m.note("chat-resume", kit.ErrorText(err), "error", 0)
				return
			}
			failed, held, other := 0, 0, ""
			for _, res := range reply.Results {
				if res.Status != "failed" {
					continue
				}
				failed++
				if res.Code == "AWAITING_PERMISSION" {
					held++
				} else {
					other = cmp.Or(other, res.Error)
				}
			}
			if held > 0 {
				m.note("chat-resume-held", fmt.Sprintf(i18n.Peek("rewind.interruptedHeld"), held), "error", 0)
			}
			if failed > held {
				m.note("chat-resume", fmt.Sprintf(i18n.Peek("rewind.interruptedFailed"), failed-held, other), "error", 0)
			}
		})
	}()
}

func (m *Model) dismissInterrupted(r state.Attention) {
	args := map[string]any{"key": r.EpisodeKey, "taskId": r.TaskID, "at": r.At, "action": "handle"}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		if err := m.do(ctx, "attention.update", args, nil); err != nil {
			m.dispatch(func() { m.note("chat-resume", kit.ErrorText(err), "error", 0) })
		}
	}()
}
