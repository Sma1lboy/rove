package settings

import (
	"context"
	"strconv"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func init() {
	registerSection(sectionDef{
		id:     "feedback",
		icon:   "message",
		view:   feedbackView,
		search: feedbackSearch,
	})
}

func feedbackSearch() []searchRow {
	return []searchRow{
		{id: "feedback.form", labelKey: "settings.feedback.hint", keywords: "feedback issue bug idea question github 反馈 问题"},
	}
}

type feedbackReply struct {
	Filed  bool   `json:"filed"`
	URL    string `json:"url"`
	Number *int   `json:"number"`
	Hint   string `json:"hint"`
}

type feedbackResult struct {
	Has    bool
	Filed  bool
	URL    string
	Number *int
	Hint   string
}

type feedbackState struct {
	app    *state.App
	ctx    *ui.Context
	kind   *ui.Signal[string]
	text   *ui.Signal[string]
	busy   *ui.Signal[bool]
	err    *ui.Signal[string]
	result *ui.Signal[feedbackResult]
}

func feedbackFor(m *model) *feedbackState {
	return m.stateOf("feedback", func() any {
		return &feedbackState{
			app:    m.app,
			kind:   ui.NewSignal("bug"),
			text:   ui.NewSignal(""),
			busy:   ui.NewSignal(false),
			err:    ui.NewSignal(""),
			result: ui.NewSignalFunc(feedbackResult{}, nil),
		}
	}).(*feedbackState)
}

func feedbackTitle(text string) string {
	for _, line := range strings.Split(text, "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		runes := []rune(line)
		if len(runes) > 120 {
			return strings.TrimSpace(string(runes[:119])) + "…"
		}
		return line
	}
	return ""
}

func (st *feedbackState) submit() {
	body := strings.TrimSpace(st.text.Peek())
	if body == "" {
		st.err.Set(i18n.Peek("settings.feedback.empty"))
		return
	}
	kind := st.kind.Peek()
	if kind == "" {
		kind = "bug"
	}
	title := feedbackTitle(body)
	st.busy.Set(true)
	st.err.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()
		var reply feedbackReply
		err := st.app.Client.Request(ctx, "feedback.send", map[string]any{
			"title": title,
			"body":  body,
			"kind":  kind,
		}, &reply)
		st.app.Post(func() {
			st.busy.Set(false)
			if err != nil {
				msg := errorText(err)
				st.err.Set(msg)
				if st.ctx != nil {
					st.ctx.AddToast(ui.Toast{Title: msg, Type: "error"})
				}
				return
			}
			st.result.Set(feedbackResult{
				Has:    true,
				Filed:  reply.Filed,
				URL:    reply.URL,
				Number: reply.Number,
				Hint:   reply.Hint,
			})
			if reply.Filed {
				st.text.Set("")
			}
		})
	}()
}

func feedbackView(app *state.App, m *model) {
	sz := typeScale(app)
	st := feedbackFor(m)
	if c := ui.Current(); c != nil {
		st.ctx = c
	}
	settingGroup(app, "", func() {
		settingStackRow(app, "feedback.form", tr("settings.feedback.prompt"), tr("settings.feedback.hint"), func() {
			area := ui.TextArea(st.text)
			area.Placeholder(tr("settings.feedback.placeholder"))
			area.Label(tr("settings.feedback.prompt"))
			area.Lines(3, 10)
			area.Key("feedback-text")
			area.Style(s.Of(
				inputStyle(app),
				s.Width(s.Fill), s.MinHeight(96), s.MaxHeight(260), s.Padding(8, 10),
			))
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Row().Style(
					s.Background(func() s.Color { return app.Palette.Get().Inset }),
					s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
					s.Radius(8), s.Padding(2), s.Gap(2), s.Align(s.Center),
				).Children(func() {
					for _, value := range []string{"bug", "idea", "question"} {
						v := value
						active := func() bool { return st.kind.Get() == v }
						ui.Row().Style(
							s.Height(24), s.Padding(0, 10), s.Radius(6), s.Align(s.Center), s.Justify(s.Center),
							s.Cursor(s.CursorPointer),
							s.Background(func() s.Color {
								p := app.Palette.Get()
								if active() {
									return p.Paper
								}
								return s.Transparent
							}),
						).OnClick(func() {
							if !st.busy.Peek() {
								st.kind.Set(v)
							}
						}).Key("feedback-kind:" + v).Role(ui.RoleButton).
							Label(tr("settings.feedback." + v)).Children(func() {
							ui.Text(tr("settings.feedback."+v)).Style(
								s.FontSize(sz.Meta), s.SingleLine(true),
								s.TextColor(func() s.Color {
									p := app.Palette.Get()
									if active() {
										return p.Ink
									}
									return p.Muted
								}),
							)
						})
					}
				})
				ui.Box().Style(s.Grow(1))
				settingButton(app, "feedback-submit", tr("settings.feedback.fileAsIs"), false,
					func() bool {
						if st.busy.Get() {
							return true
						}
						return strings.TrimSpace(st.text.Get()) == ""
					}, func() { st.submit() })
				settingButton(app, "feedback-draft", tr("settings.feedback.draft"), true,
					func() bool { return st.busy.Get() }, func() {
						kind := st.kind.Peek()
						if kind == "" {
							kind = "bug"
						}
						prompt := i18n.Peek("settings.feedback.reportPrompt")
						text := strings.TrimSpace(st.text.Peek())
						if text != "" {
							prompt += "\n\n" + tf("settings.feedback.reportGiven",
								"kind", i18n.T("settings.feedback."+kind), "text", text)
						}
						openAgentSession(app, prompt)
					})
			})
			ui.Show(func() bool { return st.result.Get().Has }, func() {
				ui.Column().Style(s.Width(s.Fill), s.Gap(3)).Children(func() {
					ui.Text(func() string {
						r := st.result.Get()
						if r.Filed {
							n := 0
							if r.Number != nil {
								n = *r.Number
							}
							return tf("settings.feedback.sent", "number", strconv.Itoa(n))
						}
						return tf("settings.feedback.notFiled", "hint", r.Hint)
					}).Style(
						s.FontSize(sz.Meta), s.Wrap(true),
						s.TextColor(func() s.Color {
							p := app.Palette.Get()
							if st.result.Get().Filed {
								return p.Success
							}
							return p.Muted
						}),
					)
					ui.Show(func() bool { return st.result.Get().URL != "" }, func() {
						ui.Text(func() string { return st.result.Get().URL }).Style(
							s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.Wrap(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					}, func() {})
				})
			}, func() {})
			ui.Show(func() bool { return st.err.Get() != "" }, func() {
				ui.Text(func() string { return st.err.Get() }).Style(
					s.FontSize(sz.Meta), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Error }),
				)
			}, func() {})
			ui.Text(tr("settings.feedback.note")).Style(
				s.FontSize(sz.Meta), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		})
	})
}
