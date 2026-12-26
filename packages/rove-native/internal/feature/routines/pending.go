package routines

import (
	"context"
	"slices"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"

	s "github.com/egoist/mygo/style"
)

// PendingStart is a session scheduled to start later.
type PendingStart struct {
	ID     string `json:"id"`
	At     string `json:"at"`
	Title  string `json:"title"`
	Repo   string `json:"repo"`
	Error  string `json:"error"`
	Launch bool   `json:"launch"`
}

type laterStarts struct {
	starts   *ui.Signal[[]PendingStart]
	stop     func()
	fetching bool
}

var later = map[*Model]*laterStarts{}

// fetchLater runs on the UI thread, as does its answer.
func (m *Model) fetchLater(l *laterStarts) {
	if l.fetching || !m.app.IsOpen() {
		return
	}
	l.fetching = true
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		var reply struct {
			Starts []PendingStart `json:"starts"`
		}
		err := m.do(ctx, "pendingStart.list", map[string]any{}, &reply)
		m.post(func() {
			l.fetching = false
			if err == nil {
				l.starts.Set(slices.DeleteFunc(reply.Starts, func(p PendingStart) bool { return p.Launch }))
			}
		})
	}()
}

func (m *Model) pollLater(l *laterStarts) {
	l.stop = m.ctx.After(5*time.Second, func() {
		if m.app.Page.Peek() != "routines" {
			l.stop = nil
			return
		}
		if !m.ctx.WindowHidden().Peek() {
			m.fetchLater(l)
		}
		m.pollLater(l)
	})
}

func (m *Model) cancelStart(l *laterStarts, id string) {
	key := "cancel:" + id
	if !m.claim(key) {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		err := m.do(ctx, "pendingStart.cancel", map[string]any{"id": id}, nil)
		m.post(func() {
			m.release(key)
			if err != nil {
				kit.Toast(m.ctx, "error", fill("routines.laterCancelFailed", "error", kit.ErrorText(err)))
				return
			}
			l.starts.Set(slices.DeleteFunc(slices.Clone(l.starts.Peek()), func(p PendingStart) bool { return p.ID == id }))
			go m.Refresh()
		})
	}()
}

func startsAt(at string, now time.Time) string {
	t := parseISO(at)
	if t.IsZero() {
		return at
	}
	if y, d := now.Year(), now.YearDay(); t.Year() == y && t.YearDay() == d {
		return t.Format("15:04")
	}
	return weekdayShort(t) + " " + t.Format("15:04")
}

// pendingSection is the "Later" list above the routines.
func pendingSection(app *state.App, m *Model) {
	l := later[m]
	if l == nil {
		l = &laterStarts{starts: ui.NewSignalFunc([]PendingStart(nil), slices.Equal)}
		later[m] = l
	}
	if l.stop == nil && m.ctx != nil && app.Page.Peek() == "routines" {
		m.fetchLater(l)
		m.pollLater(l)
	}
	muted := s.TextColor(func() s.Color { return app.Palette.Get().Muted })
	meta := s.FontSize(kit.Type(app).Meta)
	ui.Dynamic(func() {
		starts := l.starts.Get()
		if len(starts) == 0 {
			return
		}
		ui.Column().Style(s.Width(s.Fill), s.Padding(0, 24, 8, 24)).Children(func() {
			ui.Text(func() string { return i18n.T("routines.laterStarts") }).Style(
				meta, s.FontWeight(s.Medium), muted, s.Padding(0, 8, 4, 8),
			)
			for _, p := range starts {
				ui.Column().Style(s.Width(s.Fill), s.Gap(2), s.Padding(8, 8)).Key("later:" + p.ID).Children(func() {
					ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
						ui.Text(p.Title).Style(
							s.Grow(1), s.MinWidth(0), s.SingleLine(true), s.FontSize(kit.Type(app).Body),
							s.FontWeight(s.Medium), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						)
						ui.Text(startsAt(p.At, time.Now())).Style(meta, s.Font(theme.MonoFont), muted)
						kit.IconButton(app, kit.IconButtonProps{
							Key: "later-cancel:" + p.ID, Icon: "close",
							Label:    func() string { return i18n.T("routines.laterCancel") },
							Disabled: func() bool { return m.BusyKey("cancel:" + p.ID) },
							OnClick:  func() { m.cancelStart(l, p.ID) },
						})
					})
					ui.Text(repoLabel(m, p.Repo)).Style(meta, s.Font(theme.MonoFont), muted, s.SingleLine(true))
					if p.Error != "" {
						ui.Text(fill("routines.laterFailed", "error", p.Error)).Style(
							meta, s.Font(theme.MonoFont), s.Wrap(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
						)
					}
				})
			}
		})
	})
}
