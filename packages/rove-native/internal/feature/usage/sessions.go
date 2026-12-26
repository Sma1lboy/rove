package usage

import (
	"fmt"
	"math"
	"strconv"
	"strings"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/icons"
	"rove-native/internal/state"

	s "github.com/egoist/mygo/style"
)

const sessionsShown = 5

func sessionsSection(app *state.App, m *Model) {
	old := m.SessionsOld.Get()
	loaded := m.SessionsLoaded.Get()
	errText := m.SessionsErr.Get()
	stale := m.SessionsStale.Get()
	data := m.Sessions.Get()
	period := m.Period.Get()

	ui.Column().Style(s.Width(s.Fill), s.Gap(10)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Center)).Children(func() {
			sectionHeading(app, i18nP("usage.bySession.title"))
			ui.Box().Style(s.Grow(1))
			ui.Row().Style(s.Gap(6), s.Align(s.Center)).Children(func() {
				ui.Text(func() string { return i18nT("usage.bySession.shareHead") }).Style(
					s.FontSize(typeScale(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
				ui.Text(func() string { return i18nT("usage.usdHead") }).Style(
					s.FontSize(typeScale(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
				)
			})
		})
		if old {
			note(app, i18nP("usage.bySession.oldRove"))
			return
		}
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Start)).Children(func() {
			ui.Row().Style(s.Radius(8), s.Padding(2), s.Gap(2), s.Background(func() s.Color { return app.Palette.Get().Inset })).Children(func() {
				for _, p := range []string{"today", "week"} {
					key := "usage-period:" + p
					active := period == p
					pp := p
					labelKey := "usage.bySession.today"
					if p == "week" {
						labelKey = "usage.bySession.week"
					}
					segButton(app, key, labelKey, active, func() { m.SetPeriod(pp) })
				}
			})
		})
		if errText != "" {
			sectionError(app, m, errText, "usage-retry-sessions", m.loadSessions)
		}
		if !loaded {
			pendingRows(app, 8, 24)
			return
		}
		if data == nil {
			if errText != "" {
				return
			}
			pendingRows(app, 8, 24)
			return
		}
		if data.Scanning != nil && data.Sessions == nil {
			note(app, fillT("usage.stats.scanning", "done", strconv.Itoa(data.Scanning.Done), "total", strconv.Itoa(data.Scanning.Total)))
			pendingRows(app, 8, 24)
			return
		}
		if data.Failed && data.Sessions == nil {
			sectionError(app, m, i18nP("usage.bySession.failed"), "usage-retry-sessions", m.loadSessions)
			return
		}
		if data.Failed {
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Text(func() string { return i18nT("usage.bySession.failed") }).Style(
					s.FontSize(typeScale(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Error }),
				)
				linkButton(app, "usage-retry-sessions", func() string { return i18nT("usage.retry") }, m.loadSessions, app.Palette.Get().Accent)
			})
		}
		if stale {
			note(app, i18nP("usage.stale"))
		}
		if data.Sessions == nil {
			return
		}
		engines := data.Sessions.Today
		if period == "week" {
			engines = data.Sessions.Week
		}
		if len(engines) == 0 {
			note(app, i18nP("usage.bySession.empty"))
		} else {
			for _, eng := range engines {
				engineBlock(app, m, eng)
			}
		}
		hasUntied := false
		for _, eng := range engines {
			if eng.Untied != nil {
				hasUntied = true
				break
			}
		}
		if hasUntied {
			note(app, i18nP("usage.bySession.untiedHint"))
		}
		note(app, i18nP("usage.bySession.scope"))
		unread := unreadEngines(m, data.Readers)
		if len(unread) > 0 {
			names := make([]string, 0, len(unread))
			for _, id := range unread {
				names = append(names, m.EngineName(id))
			}
			note(app, fill("usage.bySession.unread", "engines", strings.Join(names, ", ")))
		}
	})
}

func unreadEngines(m *Model, readers []string) []string {
	known := map[string]bool{}
	for _, r := range readers {
		known[r] = true
	}
	seen := map[string]bool{}
	var out []string
	for _, t := range m.app.Tasks.Peek() {
		if t.Engine == nil {
			continue
		}
		id := t.Engine.Protocol
		if id == "" {
			id = t.Engine.ID
		}
		if id != "" && !known[id] && !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	return out
}

func engineBlock(app *state.App, m *Model, eng EngineUse) {
	open := m.Fold("sess:more:" + eng.Engine)
	limit := sessionsShown
	if open {
		limit = len(eng.Sessions)
	}
	ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Padding(6, 0)).Children(func() {
			ui.Text(func() string { return m.EngineName(eng.Engine) }).Style(
				s.FontSize(typeScale(app).Body), s.FontWeight(s.Semibold), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Box().Style(s.Grow(1))
			ui.Text(compactTokens(eng.Total.Tokens)).Style(
				s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			ui.Text(func() string { return sumUsd(eng.Total.Cost, eng.Total.UnpricedTokens) }).Style(
				s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
			)
		})
		n := limit
		if n > len(eng.Sessions) {
			n = len(eng.Sessions)
		}
		for _, sess := range eng.Sessions[:n] {
			sessionFamily(app, m, sess, eng.Total)
		}
		if len(eng.Sessions) > sessionsShown {
			rest := len(eng.Sessions) - sessionsShown
			label := "usage.bySession.more"
			if open {
				label = "usage.bySession.fewer"
			}
			foldButton(app, m, "usage-more-sessions:"+eng.Engine, fill(label, "count", strconv.Itoa(rest)), open, "sess:more:"+eng.Engine)
		}
		if eng.Untied != nil {
			useLine(app, m, i18nP("usage.bySession.untied"), "", *eng.Untied, eng.Total, "")
		}
	})
}

func sessionFamily(app *state.App, m *Model, sess SessionUse, of Use) {
	if len(sess.Children) == 0 {
		label, ok := m.TaskLabel(sess.TaskID)
		name := label
		if !ok {
			name = i18nP("usage.removedTask")
		}
		useLine(app, m, name, sess.TaskID, sess.Total, of, "")
		return
	}
	open := m.Fold("sess:fam:" + sess.TaskID)
	count := len(sess.Children)
	label, ok := m.TaskLabel(sess.TaskID)
	name := label
	openID := sess.TaskID
	if !ok {
		name = i18nP("usage.removedTask")
		openID = ""
	}
	ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
		useLine(app, m, name, openID, sess.Total, of, "")
		childKey := "usage-children:" + sess.TaskID
		childLabel := fill("usage.bySession.children", "count", strconv.Itoa(count))
		if count == 1 {
			childLabel = i18nP("usage.bySession.childrenOne")
		}
		ui.Row().Style(
			s.Width(s.Fill), s.Gap(6), s.Align(s.Center), s.Padding(4, 0, 4, 8),
			s.Cursor(s.CursorPointer),
		).OnClick(func() { m.ToggleFold("sess:fam:" + sess.TaskID) }).Key(childKey).Role(ui.RoleButton).Label(childLabel).Children(func() {
			chevron(app, open)
			ui.Text(childLabel).Style(s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
		})
		if open {
			ui.Column().Style(s.Width(s.Fill), s.Gap(2), s.Padding(2, 0, 4, 18)).Children(func() {
				if sess.Own.Tokens > 0 {
					useLine(app, m, i18nP("usage.bySession.itself"), "", sess.Own, of, "")
				}
				for _, child := range sess.Children {
					label, ok := m.TaskLabel(child.TaskID)
					name := label
					id := child.TaskID
					if !ok {
						name = i18nP("usage.removedTask")
						id = ""
					}
					useLine(app, m, name, id, child.Own, of, "")
				}
			})
		}
	})
}

func useLine(app *state.App, m *Model, name, taskID string, use, of Use, _ string) {
	share := 0.0
	if of.Weighted > 0 {
		share = use.Weighted / of.Weighted
	}
	row := ui.Column().Style(
		s.Width(s.Fill), s.Gap(1), s.Padding(5, 8), s.Radius(6),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Text(name).Style(
				s.FontSize(typeScale(app).Meta), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color {
					p := app.Palette.Get()
					if taskID == "" && name == i18nP("usage.removedTask") {
						return p.Subtle
					}
					return p.Ink
				}),
			)
			ui.Text(percentText(share)).Style(
				s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			ui.Text(func() string { return sumUsd(use.Cost, use.UnpricedTokens) }).Style(
				s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
			)
		})
		ui.Text(fill("usage.bySession.tokens", "tokens", compactTokens(use.Tokens), "output", compactTokens(use.Output))).Style(
			s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	})
	if taskID != "" {
		row.Style(s.Cursor(s.CursorPointer)).OnClick(func() { m.OpenSession(taskID) }).
			Key("usage-session:" + taskID).Role(ui.RoleButton).Label(name)
	} else {
		row.Label(name)
	}
}

func foldButton(app *state.App, m *Model, key, label string, open bool, foldKey string) {
	ui.Row().Style(
		s.Width(s.Fill), s.Gap(6), s.Align(s.Center), s.Padding(5, 8), s.Radius(6),
		s.Cursor(s.CursorPointer),
	).OnClick(func() { m.ToggleFold(foldKey) }).Key(key).Role(ui.RoleButton).Label(label).Children(func() {
		chevron(app, open)
		ui.Text(label).Style(s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
	})
}

func chevron(app *state.App, open bool) ui.Element {
	name := "chevron-right"
	if open {
		name = "chevron-down"
	}
	return icons.Icon(name).Style(s.Width(11), s.Height(11), s.NoShrink(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
}

func percentText(n float64) string {
	if n > 0 && n < 0.01 {
		return "<1%"
	}
	if n < 1 && n >= 0.995 {
		return fmt.Sprintf("%.1f%%", math.Floor(n*1000)/10)
	}
	return fmt.Sprintf("%.0f%%", math.Round(n*100))
}
