package chat

import (
	"fmt"
	"regexp"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

func liveTextRow(app *state.App, m *Model) {
	ui.Column().Style(s.Width(s.Fill)).Children(func() {
		markdown.View(func() string {
			_ = m.Live.Get()
			_ = m.Entries.Get()
			return m.liveTextFor(m.current())
		}, &m.md)
	})
}

var askBestSuffix = regexp.MustCompile(`\s*[(（](?:recommended|推荐)[)）]\s*$`)

func askOptionLabel(label string) (string, bool) {
	if loc := askBestSuffix.FindStringIndex(label); loc != nil {
		if text := strings.TrimSpace(label[:loc[0]]); text != "" {
			return text, true
		}
	}
	return label, false
}

func hasDenyOption(ask *bridge.LiveAsk) bool {
	for _, option := range ask.Options {
		if option.Key == "deny" {
			return true
		}
	}
	return false
}

func liveAskRow(app *state.App, m *Model) {
	lv := m.Live.Get()
	if lv.Live == nil || lv.Live.Ask == nil {
		return
	}
	ask := lv.Live.Ask
	id := ask.ID
	pending := func() bool {
		cur := m.Live.Get()
		return cur.AnswerPending || cur.Live == nil || cur.Live.Ask == nil || cur.Live.Ask.ID != id
	}
	ui.Column().Key("chat-ask:"+id).Style(
		s.Width(s.Fill), s.MarginTop(12), s.Gap(4), s.Padding(8), s.Radius(12),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Align(s.Start)).Children(func() {
			ui.Box().Style(s.Grow(1), s.Padding(4, 8, 2, 8)).Children(func() {
				ui.Text(ask.Title).Style(
					s.FontSize(bodySize(app)), s.FontWeight(s.Semibold), s.LineHeight(1.4),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			})
			ui.Show(func() bool { return m.Live.Get().AnswerPending }, func() {
				ui.Spinner().Label(func() string { return i18n.T("chat.askSending") })
			}, func() {})
			if !hasDenyOption(ask) {
				skipHover := ui.NewSignal(false)
				ui.Button("").Key("chat-ask-skip:"+id).Label(i18n.T("chat.askSkip")).
					Tooltip(i18n.T("chat.askSkip")).
					Disabled(pending).
					OnHover(skipHover.Set).
					OnClick(func() { m.AnswerAsk(id, "deny") }).
					Style(s.Width(24), s.Height(24), s.Padding(0), s.Radius(999), s.BorderWidth(0),
						s.Background(func() s.Color {
							if skipHover.Get() {
								return app.Palette.Get().Hover
							}
							return s.Transparent
						}),
					).Children(func() {
					icons.Icon("close").Style(
						s.Width(14), s.Height(14),
						s.TextColor(func() s.Color {
							if skipHover.Get() {
								return app.Palette.Get().Ink
							}
							return app.Palette.Get().Muted
						}),
					)
				})
			}
		})
		if len(ask.Steps) > 0 {
			ui.Row().Style(
				s.Width(s.Fill), s.Gap(2), s.Padding(4), s.Radius(12), s.Align(s.Center),
				s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				s.Background(func() s.Color { return app.Palette.Get().Inset }),
			).Children(func() {
				for i, step := range ask.Steps {
					index := i
					current := step.Current
					label := step.Label
					if step.Done {
						label = "✓ " + label
					}
					el := ui.Button(label).Key(fmt.Sprintf("chat-ask-step:%s:%d", id, index)).Label(label).
						Disabled(pending).
						OnClick(func() { m.AnswerAsk(id, fmt.Sprintf("step:%d", index)) }).
						Style(s.FontSize(metaSize(app)), s.FontWeight(s.Medium), s.Height(24), s.Padding(0, 12), s.Radius(8),
							s.Background(func() s.Color {
								if current {
									return app.Palette.Get().Menu
								}
								return s.Transparent
							}),
							s.TextColor(func() s.Color {
								if current {
									return app.Palette.Get().Ink
								}
								return app.Palette.Get().Muted
							}),
						)
					el.Tooltip(label)
				}
			})
		}
		if len(ask.Body) > 0 {
			ui.Text(strings.Join(ask.Body, "\n")).Selectable().Style(
				s.Font("monospace"), s.FontSize(metaSize(app)), s.LineHeight(1.45), s.Padding(0, 8, 4, 8),
				s.MaxHeight(160), s.Overflow(s.Scroll),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
		ui.Show(func() bool { return m.Live.Get().AnswerErr != "" }, func() {
			ui.Text(func() string { return fmt.Sprintf(i18n.T("chat.askFailed"), m.Live.Get().AnswerErr) }).Style(
				s.FontSize(metaSize(app)), s.Padding(0, 8, 4, 8),
				s.TextColor(func() s.Color { return app.Palette.Get().Error }),
			)
		}, func() {})
		for i, option := range ask.Options {
			index := i
			labelText, best := askOptionLabel(option.Label)
			weight := s.Regular
			if best {
				weight = s.Semibold
			}
			opt := option
			hovered := ui.NewSignal(false)
			ui.Button("").Key(fmt.Sprintf("chat-ask-option:%s:%d", id, index)).Label(labelText).
				Disabled(pending).
				OnHover(hovered.Set).
				OnClick(func() { m.AnswerAsk(id, opt.Key) }).
				Style(s.Width(s.Fill), s.MinHeight(37), s.Padding(8, 12), s.Radius(8), s.Gap(8), s.Align(s.Start), s.BorderWidth(0),
					s.Background(func() s.Color {
						if hovered.Get() {
							return app.Palette.Get().Hover
						}
						return s.Transparent
					}),
				).Children(func() {
				ui.Column().Style(s.Grow(1), s.Gap(2), s.Align(s.Start)).Children(func() {
					ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
						if best {
							icons.Icon("star-filled").Style(
								s.Width(14), s.Height(14),
								s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
							)
						}
						ui.Text(labelText).Style(
							s.FontSize(bodySize(app)), s.FontWeight(weight), s.LineHeight(1.4),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						)
					})
					if opt.Detail != "" {
						ui.Text(opt.Detail).Style(
							s.FontSize(metaSize(app)), s.LineHeight(1.4),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					}
				})
				ui.Box().Style(s.Width(14), s.Height(20), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
					icons.Icon("chevron-right").Style(
						s.Width(14), s.Height(14),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				})
			})
		}
	})
}
