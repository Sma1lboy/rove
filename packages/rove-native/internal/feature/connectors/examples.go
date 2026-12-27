package connectors

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func exampleText(app *state.App, text string) string {
	return i18n.T("connectors.ex." + text)
}

func exampleTone(app *state.App, tone string) s.Color {
	p := app.Palette.Get()
	switch tone {
	case "success":
		return p.Success
	case "warning":
		return p.Warning
	case "error":
		return p.Error
	case "info":
		return p.Info
	case "accent":
		return p.Accent
	}
	return p.Muted
}

func exampleFrame(app *state.App, label, note string, children func()) ui.Element {
	sz := kit.Type(app)
	return ui.Column().Style(
		s.Width(s.Fill), s.Padding(12), s.Gap(12), s.Radius(10),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Baseline), s.Justify(s.SpaceBetween)).Children(func() {
			ui.Text(label).Style(
				s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
				s.Grow(1), s.MinWidth(0),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			ui.Text(note).Style(
				s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
		children()
	})
}

func exampleLine(app *state.App, iconName, title, note, state, tone string) ui.Element {
	sz := kit.Type(app)
	return ui.Row().Style(s.Width(s.Fill), s.Gap(9), s.Align(s.Center)).Children(func() {
		ui.Box().Style(s.Width(18), s.Height(18), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
			icons.Icon(iconName).Style(
				s.Width(16), s.Height(16), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
			ui.Text(title).Style(
				s.FontSize(sz.Body), s.FontWeight(s.Medium), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			if note != "" {
				ui.Text(note).Style(
					s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			}
		})
		if state != "" {
			ui.Text(state).Style(
				s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.NoShrink(true), s.Wrap(true),
				s.TextColor(func() s.Color { return exampleTone(app, tone) }),
			)
		}
	})
}

func exampleSaid(app *state.App, text string) ui.Element {
	sz := kit.Type(app)
	return ui.Row().Style(s.Width(s.Fill), s.Justify(s.End)).Children(func() {
		ui.Box().Style(
			s.Padding(8, 12), s.Radius(10), s.MaxWidth(s.Percent(85)),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
		).Children(func() {
			ui.Text(text).Style(
				s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
	})
}

func exampleSampleChat(app *state.App, ask, by, answer string) func() {
	return func() {
		sz := kit.Type(app)
		exampleSaid(app, ask)
		ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
			ui.Text(by).Style(
				s.FontSize(sz.Body), s.FontWeight(s.Medium),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Text(answer).Style(
				s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
	}
}

func connectorExample(app *state.App, id string) ui.Element {
	label := exampleText(app, id+"Label")
	if id == "machines" {
		label = i18n.T("connectors.ex.machinesLabel")
	}
	note := i18n.T("connectors.ex.note")
	switch id {
	case "github":
		return exampleFrame(app, label, note, func() {
			exampleLine(app, "git-branch", "fix/coupon-limit", "storefront · main", "", "")
			ui.Column().Style(s.Width(s.Fill), s.Padding(12, 0, 0, 0), s.BorderWidth(1, 0, 0, 0), s.BorderColor(func() s.Color { return app.Palette.Get().Line })).Children(func() {
				exampleLine(app, "git-pull-request", exampleText(app, "githubPr"), exampleText(app, "githubFrom"), exampleText(app, "githubOpen"), "success")
			})
		})
	case "phone":
		return exampleFrame(app, label, note, func() {
			exampleLine(app, "inbox", exampleText(app, "phoneTask"), exampleText(app, "phoneAsk"), exampleText(app, "phoneWaiting"), "warning")
			exampleSaid(app, exampleText(app, "phoneSay"))
		})
	case "lark", "weixin":
		return exampleFrame(app, label, note, exampleSampleChat(app, exampleText(app, "chatAsk"), exampleText(app, "by"), exampleText(app, "chatAnswer")))
	case "e2b":
		return exampleFrame(app, label, note, func() {
			exampleLine(app, "cloud-computing", exampleText(app, "e2bPlace"), exampleText(app, "e2bWhere"), "", "")
			ui.Column().Style(s.Width(s.Fill), s.Padding(12, 0, 0, 0), s.BorderWidth(1, 0, 0, 0), s.BorderColor(func() s.Color { return app.Palette.Get().Line })).Children(func() {
				exampleLine(app, "terminal", exampleText(app, "e2bTask"), "storefront", exampleText(app, "e2bRunning"), "accent")
			})
		})
	case "machines":
		return exampleFrame(app, label, note, func() {
			exampleLine(app, "device-desktop", exampleText(app, "machine"), "@demo-dev", exampleText(app, "machineSame"), "")
		})
	case "inbox":
		return exampleFrame(app, label, note, func() {
			exampleLine(app, "inbox", exampleText(app, "inboxFrom"), exampleText(app, "inboxText"), exampleText(app, "inboxOnly"), "")
		})
	case "mcp":
		return exampleFrame(app, label, note, func() {
			exampleLine(app, "plug", exampleText(app, "mcpCall"), exampleText(app, "mcpFrom"), exampleText(app, "mcpMode"), "")
		})
	}
	return exampleFrame(app, label, note, func() {})
}
