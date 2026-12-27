package usage

import (
	"strconv"
	"strings"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"

	s "github.com/egoist/mygo/style"
)

const sessionsShown = 5

func sessionsSection(app *state.App, m *Model) {
	old := m.SessionsOld.Get()
	errText := m.SessionsErr.Get()
	stale := m.SessionsStale.Get()
	data := m.Sessions.Get()
	period := m.Period.Get()

	ui.Column().Style(s.Width(s.Fill)).Children(func() {
		if old {
			paragraph(app, i18nP("usage.bySession.oldRove"), mutedC)
			return
		}
		headRow(app, i18nP("usage.bySession.title"), func() { columnHead(app, "usage.bySession.shareHead") })
		ui.Row().Children(func() {
			kit.Segmented(app, "usage-period", period, []kit.Pick{
				{Value: "today", Label: func() string { return i18nT("usage.bySession.today") }},
				{Value: "week", Label: func() string { return i18nT("usage.bySession.week") }},
			}, m.SetPeriod)
		})
		failed := errText != "" || data != nil && data.Failed
		if failed {
			message := errText
			if message == "" {
				message = i18nP("usage.bySession.failed")
			}
			sectionError(app, message, "usage-retry-sessions", m.loadSessions)
		}
		if data == nil || data.Sessions == nil {
			if !failed {
				if data != nil && data.Scanning != nil {
					note(app, fill("usage.stats.scanning", "done", strconv.Itoa(data.Scanning.Done), "total", strconv.Itoa(data.Scanning.Total)))
				}
				pendingRows(app, 8)
			}
			return
		}
		engines := data.Sessions.Today
		if period == "week" {
			engines = data.Sessions.Week
		}
		staleBlock(m, stale, func() {
			if len(engines) == 0 {
				note(app, i18nP("usage.bySession.empty"))
			} else {
				ui.Column().Style(s.Margin(12, 0, 0, 0)).Children(func() {
					columns(app, 34, 6, 20, func() {
						for _, eng := range engines {
							engineBlock(app, m, eng)
						}
					})
				})
			}
			for _, eng := range engines {
				if eng.Untied != nil {
					note(app, i18nP("usage.bySession.untiedHint"))
					break
				}
			}
			note(app, i18nP("usage.bySession.scope"))
			unread, machines := unreadEngines(m, data.Readers)
			if len(unread) > 0 {
				names := make([]string, 0, len(unread))
				for _, id := range unread {
					names = append(names, m.EngineName(id))
				}
				note(app, fill("usage.bySession.unread", "engines", strings.Join(names, ", ")))
			}
			if len(machines) > 0 {
				note(app, fill("usage.bySession.machines", "machines", strings.Join(machines, ", ")))
			}
		})
	})
}

func engineBlock(app *state.App, m *Model, eng EngineUse) {
	foldKey := "sess:more:" + eng.Engine
	open := m.Fold(foldKey)
	n := len(eng.Sessions)
	if !open {
		n = min(n, sessionsShown)
	}
	ui.Column().Style(s.Width(s.Fill)).Children(func() {
		ui.Column().Style(s.Padding(2, 0)).Children(func() {
			leader(app, func() {
				text(app, m.EngineName(eng.Engine), inkC).Style(s.FontWeight(s.Bold))
			}, func() {
				text(app, kit.Tokens(eng.Total.Tokens), inkC)
				usdColumn(app, sumUsd(eng.Total.Cost, eng.Total.UnpricedTokens))
			})
		})
		for _, sess := range eng.Sessions[:n] {
			sessionFamily(app, m, sess, eng.Total)
		}
		if len(eng.Sessions) > sessionsShown {
			label := i18nP("usage.bySession.fewer")
			if !open {
				label = fill("usage.bySession.more", "count", strconv.Itoa(len(eng.Sessions)-sessionsShown))
			}
			foldButton(app, m, "usage-more-sessions:"+eng.Engine, label, open, foldKey)
		}
		if eng.Untied != nil {
			useLine(app, m, i18nP("usage.bySession.untied"), "", true, *eng.Untied, eng.Total)
		}
	})
}

// taskLine is one session's line: it opens the session, unless it is gone.
func taskLine(app *state.App, m *Model, taskID string, use, of Use) {
	name, ok := m.TaskLabel(taskID)
	if !ok {
		useLine(app, m, i18nP("usage.removedTask"), "", true, use, of)
		return
	}
	useLine(app, m, name, taskID, false, use, of)
}

func sessionFamily(app *state.App, m *Model, sess SessionUse, of Use) {
	foldKey := "sess:fam:" + sess.TaskID
	open := m.Fold(foldKey)
	count := len(sess.Children)
	ui.Column().Style(s.Width(s.Fill)).Children(func() {
		taskLine(app, m, sess.TaskID, sess.Total, of)
		if count == 0 {
			return
		}
		label := fill("usage.bySession.children", "count", strconv.Itoa(count))
		if count == 1 {
			label = i18nP("usage.bySession.childrenOne")
		}
		foldButton(app, m, "usage-children:"+sess.TaskID, label, open, foldKey)
		if open {
			ui.Column().Style(s.Padding(0, ch(app), 4, 10+2*ch(app))).Children(func() {
				if sess.Own.Tokens > 0 {
					useLine(app, m, i18nP("usage.bySession.itself"), "", true, sess.Own, of)
				}
				for _, child := range sess.Children {
					taskLine(app, m, child.TaskID, child.Own, of)
				}
			})
		}
	})
}

func useLine(app *state.App, m *Model, name, taskID string, faint bool, use, of Use) {
	share := 0.0
	if of.Weighted > 0 {
		share = use.Weighted / of.Weighted
	}
	body := func() {
		leader(app, func() {
			color := inkC
			if faint {
				color = subtleC
			}
			text(app, name, color).Style(s.MinWidth(0), s.Shrink(1))
		}, func() {
			text(app, percentText(share), inkC)
			usdColumn(app, sumUsd(use.Cost, use.UnpricedTokens))
		})
		text(app, fill("usage.bySession.tokens", "tokens", kit.Tokens(use.Tokens), "output", kit.Tokens(use.Output)), subtleC).
			Style(s.PaddingLeft(2 * ch(app)))
	}
	if taskID == "" {
		ui.Column().Style(s.Padding(2, 0)).Children(body)
		return
	}
	// The hover fill reaches 1ch past the column on both sides; the text does not move.
	pressable(app, "usage-session:"+taskID, name, func() { m.OpenSession(taskID) }, body).
		Style(s.Width(s.Auto), s.Margin(0, -ch(app)))
}

func foldButton(app *state.App, m *Model, key, label string, open bool, foldKey string) {
	pressable(app, key, label, func() { m.ToggleFold(foldKey) }, func() {
		ui.Row().Style(s.Gap(6), s.Align(s.Center), s.PaddingLeft(ch(app))).Children(func() {
			chevron(app, open)
			text(app, label, subtleC)
		})
	})
}
