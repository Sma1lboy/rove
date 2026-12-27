package connectors

import (
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func inboxCard(app *state.App, m *model, flash bool, example func()) ui.Element {
	v := m.Inbox.Peek()
	status := v.Status
	return ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
		ui.Column().Style(cardStyle(app, flash), s.Gap(8)).Children(func() {
			cardHead(app, "inbox", i18n.T("connectors.inboxTitle"), i18n.T("connectors.inboxNote"))
			if len(status.Tokens) == 0 {
				example()
			}
			ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(12), s.Align(s.Center)).Children(func() {
				kit.Button(app, kit.ButtonProps{Key: "inbox-new", Label: func() string { return i18n.T("connectors.inboxNew") }, Tone: kit.Primary, OnClick: m.inboxNewOpen})
			})
			switch {
			case v.Loaded && status.Address != nil:
				inboxFacts(app, func() {
					inboxFact(app, i18n.T("connectors.inboxAddress"), func() {
						inboxSelectable(app, status.Address.URL)
					})
					inboxFact(app, i18n.T("connectors.inboxKey"), func() {
						inboxSelectable(app, status.Address.Recipient)
						inboxLink(app, "inbox-rotate", i18n.T("connectors.inboxRotate"), v.Busy, func() {
							m.updateInbox(func(in *inboxView) { in.Confirm = "rotate" })
						})
					})
				})
			case v.Loaded:
				kit.Note(app, i18n.T("connectors.inboxNone"))
			case v.Err != "":
				ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(12), s.Padding(12, 0), s.Align(s.Center)).Children(func() {
					kit.ErrorLine(app, fill("connectors.inboxLoadFailed", "error", v.Err))
					kit.Button(app, kit.ButtonProps{Key: "inbox-retry", Label: func() string { return i18n.T("connectors.retry") }, OnClick: m.inboxRetry})
				})
			default:
				inboxSkeleton(app)
			}
			if v.Confirm == "rotate" {
				confirmBlock(app, "inbox-rotate-confirm", i18n.T("connectors.inboxRotateBody"),
					i18n.T("connectors.inboxRotate"), v.Busy, m.inboxRotate, m.inboxCancelConfirm)
			}
		})
		// Two columns from 640px, as rove-web's bento; the summary card spans them.
		ui.Box().Style(s.Width(s.Fill), s.Columns(s.RepeatAutoFill(s.Fr(1).Min(316))), s.Gap(8)).Children(func() {
			for _, token := range status.Tokens {
				inboxTokenCard(app, m, v, token)
			}
		})
	})
}

func inboxSkeleton(app *state.App) {
	ui.Column().Style(s.Width(s.Fill)).Label(func() string { return i18n.T("connectors.loading") }).Children(func() {
		for _, width := range []float32{60, 40} {
			ui.Row().Style(s.Width(s.Fill), s.Height(28), s.Align(s.Center)).Children(func() {
				ui.Box().Style(
					s.Width(s.Percent(width)), s.Height(12), s.Radius(6),
					s.Background(func() s.Color { return app.Palette.Get().Inset }),
				)
			})
		}
	})
}

func inboxFacts(app *state.App, children func()) {
	ui.Box().Style(
		s.Width(s.Fill), s.Columns(s.Tracks(s.FitContent(), s.Fr(1))), s.GapX(20), s.GapY(8), s.Align(s.Start),
	).Children(children)
}

func inboxFact(app *state.App, term string, value func()) {
	sz := kit.Type(app)
	ui.Text(term).Style(
		s.FontSize(sz.Meta), s.LineHeight(1.5),
		s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
	)
	ui.Row().Style(s.MinWidth(0), s.Wrap(true), s.GapX(8), s.GapY(4), s.Align(s.Center)).Children(value)
}

func inboxText(app *state.App, text string, color func(theme.Palette) s.Color) ui.Element {
	sz := kit.Type(app)
	return ui.Text(text).Style(
		s.FontSize(sz.Meta), s.LineHeight(1.5), s.Wrap(true), s.MinWidth(0), s.Shrink(1),
		s.TextColor(func() s.Color { return color(app.Palette.Get()) }),
	)
}

func inboxSelectable(app *state.App, value string) {
	inboxText(app, value, kit.Ink).Style(s.Font(theme.MonoFont)).Selectable()
}

func inboxLink(app *state.App, key, label string, busy bool, onClick func()) {
	kit.LinkOff(app, key, kit.Fixed(label), func() bool { return busy }, onClick).Style(s.Padding(0))
}

func tokenTarget(token inboxToken) string {
	if token.Bot != nil {
		if !token.Bot.Ready {
			return i18n.T("connectors.inboxBotGone")
		}
		name := token.Bot.Name
		if name == "" {
			name = token.Bot.ID
		}
		return fill("connectors.inboxToBot", "name", name)
	}
	if token.RoutineID != nil {
		if token.RoutineName == nil {
			return i18n.T("connectors.inboxMissingRoutine")
		}
		return *token.RoutineName
	}
	if token.Agent {
		return i18n.T("connectors.inboxStartsAgent")
	}
	return i18n.T("connectors.inboxKeeps")
}

func recentLabel(d inboxRecent) string {
	if !d.Accepted {
		return fill("connectors.inboxRefused", "reason", d.Reason)
	}
	switch d.Reason {
	case "sent_to_bot":
		return i18n.T("connectors.inboxSentToBot")
	case "handing_off":
		return i18n.T("connectors.inboxHandingOff")
	}
	return i18n.T("connectors.inboxAccepted")
}

func inboxWhen(raw string, weekday bool) string {
	return localWhen(raw, func(t time.Time) string {
		english := i18n.Current() == "en"
		date := dayText(t)
		clock := t.Format("15:04")
		if english {
			if weekday {
				date = t.Format("Mon") + ", " + date
			}
			return date + ", " + clock
		}
		if weekday {
			date += "周" + string([]rune("日一二三四五六")[t.Weekday()])
		}
		return strings.Join([]string{date, clock}, " ")
	})
}
