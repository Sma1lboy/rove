package rich

import (
	"strconv"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

func (v *View) draftCard(turn Turn, st *cardState, d *draftData, live bool) {
	v.frame("draft", func() {
		title := ""
		var variants []variant
		if d != nil {
			title, variants = d.title, d.variants
		}
		v.head(title, "", live, "chatrich.cardDraft", func() {
			if len(variants) < 2 {
				return
			}
			labels := make([]string, len(variants))
			for i, one := range variants {
				labels[i] = one.label
				if one.label == "" {
					labels[i] = string(rune('A' + i))
				}
			}
			v.segmented("chat-card-version", st.pick, labels)
			// Another version has not been asked for.
			ui.Watch(st.pick.Get, func(int, int) { st.sent.Set("") })
		})
		at := func() int { return max(0, min(st.pick.Get(), len(variants)-1)) }
		whole := func() string {
			if len(variants) == 0 {
				return ""
			}
			one := variants[at()]
			if one.subject != "" {
				return one.subject + "\n\n" + one.text
			}
			return one.text
		}
		sz := v.size()
		ui.Column().Style(s.Width(s.Fill), s.MinHeight(96), s.Padding(8, 12), s.Radius(8),
			s.Background(v.color(paper)), s.BorderWidth(1), s.BorderColor(v.color(line))).Children(func() {
			ui.DynamicOn(at, func(i int) {
				if len(variants) == 0 {
					return
				}
				one := variants[i]
				ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
					if one.subject != "" {
						ui.Column().Style(s.Width(s.Fill), s.Padding(0, 0, 8, 0), s.BorderWidth(0, 0, 1, 0), s.BorderColor(v.color(line))).Children(func() {
							ui.Text(one.subject).Selectable().Style(s.Wrap(true), s.FontSize(sz.Body), s.FontWeight(s.Semibold), s.TextColor(v.color(ink)))
						})
					}
					ui.Text(one.text).Selectable().Style(s.Width(s.Fill), s.Wrap(true), s.FontSize(sz.Body), s.LineHeight(1.5), s.TextColor(v.color(ink)))
				})
			})
		})
		if d != nil && d.more > 0 {
			v.note(func() string { return fill("chatrich.cardMoreVersions", "n", strconv.Itoa(d.more)) })
		}
		var host *cardHost
		if d != nil && d.via != "" {
			host = v.host(turn.TaskID)
		}
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
			done, copy := copied(whole)
			kit.Button(v.env.App, kit.ButtonProps{Key: "chat-card-copy", Disabled: func() bool { return len(variants) == 0 || live }, OnClick: copy, Label: func() string {
				if done.Get() {
					return i18n.T("chatrich.copied")
				}
				return i18n.T("chatrich.copy")
			}})
			if host == nil {
				return
			}
			ui.Dynamic(func() {
				if !host.on.Get()[d.via] {
					return
				}
				via := func() string { return i18n.T("chatrich.via." + d.via) }
				sent := st.sent.Get()
				kit.Button(v.env.App, kit.ButtonProps{Key: "chat-card-send", Tone: kit.Primary, Disabled: func() bool { return live || sent == "sending" || sent == "asked" },
					Label: func() string {
						if st.sent.Get() == "asked" {
							return i18n.T("chatrich.cardSendAsked")
						}
						return fill("chatrich.cardSend", "via", via(), "to", d.to)
					},
					OnClick: func() {
						if now := st.sent.Peek(); now == "sending" || now == "asked" {
							return
						}
						st.sent.Set("sending")
						prompt := fill("chatrich.cardSendPrompt", "via", i18n.Peek("chatrich.via."+d.via), "to", d.to, "text", whole())
						v.env.SendText(turn.TaskID, turn.TabID, prompt, func(err error) {
							if err != nil {
								st.sent.Set("failed")
								return
							}
							st.sent.Set("asked")
						})
					}})
				if sent == "failed" {
					v.failure(label("chatrich.cardSendFailed"))
				}
			})
		})
	})
}
