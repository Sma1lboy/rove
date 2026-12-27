package rich

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
)

// locationCard never reads a location: Rove Desktop grants pages only
// notifications and the clipboard, so its "Allow" answers that access was
// refused, and this does the same.
func (v *View) locationCard(turn Turn, st *cardState, reason string, live bool) {
	host := v.host(turn.TaskID)
	v.frame("location", func() {
		sz := v.size()
		ui.Text(func() string {
			name := ""
			if host != nil {
				name = host.name
			}
			if name == "" {
				name = label("chatrich.cardLocationBot")()
			}
			return fill("chatrich.cardLocationAsk", "name", name)
		}).Style(s.Width(s.Fill), s.Wrap(true), s.FontSize(sz.Title), s.FontWeight(s.Semibold), s.TextColor(v.color(ink)))
		if reason != "" {
			ui.Text(reason).Selectable().Style(s.Width(s.Fill), s.Wrap(true), s.FontSize(sz.Body), s.TextColor(v.color(ink)))
		}
		ui.Dynamic(func() {
			sent := st.sent.Get()
			closed := host == nil || (turn.Open != nil && !turn.Open())
			reply := func(text, next string) {
				st.sent.Set("sending")
				v.env.SendText(turn.TaskID, turn.TabID, text, func(err error) {
					if err != nil {
						st.sent.Set("failed")
						return
					}
					st.sent.Set(next)
				})
			}
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
				switch {
				case sent == "shared":
					v.note(label("chatrich.cardLocationShared"))
				case sent == "declined":
					v.note(label("chatrich.cardLocationDeclined"))
				case closed:
					v.note(label("chatrich.cardLocationClosed"))
				default:
					busy := live || sent == "sending"
					kit.Button(v.env.App, kit.ButtonProps{Key: "chat-card-allow", Label: label("chatrich.cardLocationAllow"), Tone: kit.Primary, Disabled: func() bool { return busy }, OnClick: func() {
						reply(fill("chatrich.cardLocationNone", "why", label("chatrich.cardLocationDenied")()), "declined")
					}})
					kit.Button(v.env.App, kit.ButtonProps{Key: "chat-card-deny", Label: label("chatrich.cardLocationDeny"), Disabled: func() bool { return busy }, OnClick: func() {
						reply(label("chatrich.cardLocationNo")(), "declined")
					}})
					if sent == "failed" {
						v.failure(label("chatrich.cardSendFailed"))
					}
				}
			})
			if !closed && sent != "shared" && sent != "declined" {
				v.note(label("chatrich.cardLocationOnce"))
			}
		})
	})
}
