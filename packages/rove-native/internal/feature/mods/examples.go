package mods

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type boardCard struct {
	Ref   string
	Lane  string
	Title string
	State string
	Next  string
	Tone  string
}

func boardCards(feature string) []boardCard {
	refs := []string{"#231", "#228", "#226"}
	titles := []string{"flowCard0", "flowCard1", "flowCard2"}
	tones := []string{"accent", "warning", "success"}
	if feature == "kanban" {
		refs = []string{"01", "02", "03"}
		titles = []string{"kanbanCard0", "kanbanCard1", "kanbanCard2"}
		tones = []string{"muted", "accent", "success"}
	}
	cards := make([]boardCard, 0, 3)
	for i := 0; i < 3; i++ {
		cards = append(cards, boardCard{
			Ref:   refs[i],
			Lane:  i18n.T("mods." + feature + "Lane" + string(rune('0'+i))),
			Title: i18n.T("mods." + titles[i]),
			State: i18n.T("mods." + feature + "State" + string(rune('0'+i))),
			Next:  i18n.T("mods." + feature + "Next" + string(rune('0'+i))),
			Tone:  tones[i],
		})
	}
	return cards
}

func boardTone(app *state.App, tone string) s.Color {
	p := app.Palette.Get()
	switch tone {
	case "accent":
		return p.Accent
	case "success":
		return p.Success
	case "warning":
		return p.Warning
	case "error":
		return p.Error
	case "info":
		return p.Info
	}
	return p.Muted
}

func exampleBoard(app *state.App, m *Model, feature, name string) ui.Element {
	sz := kit.Type(app)
	cards := boardCards(feature)
	picked := m.FeaturePick.Peek()
	hint := i18n.T("mods.exHint")
	if picked >= 0 && picked < len(cards) {
		hint = cards[picked].Next
	}
	return ui.Column().Style(panelAttr(app, 12), s.Width(s.Fill), s.Gap(10)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Center), s.Justify(s.SpaceBetween)).Children(func() {
			ui.Text(name).Style(
				s.FontSize(sz.Meta), s.SingleLine(true), s.Grow(1), s.MinWidth(0),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			ui.Text(func() string { return i18n.T("mods.exNote") }).Style(
				s.FontSize(sz.Meta), s.NoShrink(true), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Start)).Children(func() {
			for i, card := range cards {
				idx := i
				c := card
				hovered := ui.NewSignal(false)
				ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(6)).Children(func() {
					ui.Text(c.Lane).Style(
						s.FontSize(sz.Meta), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
					ui.Column().Style(
						s.Width(s.Fill), s.Padding(10), s.Gap(8), s.Radius(10), s.Cursor(s.CursorPointer),
						s.BorderWidth(1),
						s.Background(func() s.Color {
							p := app.Palette.Get()
							if picked == idx {
								return p.AccentSoft
							}
							if hovered.Get() {
								return p.Hover
							}
							return p.Surface
						}),
						s.BorderColor(func() s.Color {
							if picked == idx {
								return app.Palette.Get().Accent
							}
							return app.Palette.Get().Line
						}),
					).OnHover(hovered.Set).OnClick(func() {
						if m.FeaturePick.Peek() == idx {
							m.FeaturePick.Set(-1)
						} else {
							m.FeaturePick.Set(idx)
						}
					}).Key("mods-board:" + feature + ":" + c.Ref).Role(ui.RoleButton).
						Label(func() string { return c.Title + " · " + c.State }).Children(func() {
						ui.Text(c.Title).Style(
							s.FontSize(sz.Body), s.FontWeight(s.Medium), s.Wrap(true), s.LineHeight(theme.BodyLineHeight),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						)
						ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center), s.Justify(s.SpaceBetween)).Children(func() {
							ui.Text(c.Ref).Style(
								s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.NoShrink(true),
								s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
							)
							ui.Text(c.State).Style(
								s.FontSize(sz.Meta), s.SingleLine(true), s.Shrink(1), s.MinWidth(0),
								s.TextColor(func() s.Color { return boardTone(app, c.Tone) }),
							)
						})
					})
				})
			}
		})
		ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
			icons.Icon("arrow-right").Style(
				s.Width(14), s.Height(14), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			ui.Text(hint).Style(
				s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true), s.Grow(1), s.MinWidth(0),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
	})
}
