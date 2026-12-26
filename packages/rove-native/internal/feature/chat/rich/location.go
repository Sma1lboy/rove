package rich

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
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
				name = label("rich.cardLocationBot")()
			}
			return fill("rich.cardLocationAsk", "name", name)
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
					v.note(label("rich.cardLocationShared"))
				case sent == "declined":
					v.note(label("rich.cardLocationDeclined"))
				case closed:
					v.note(label("rich.cardLocationClosed"))
				default:
					busy := live || sent == "sending"
					v.button(buttonProps{key: "chat-card-allow", label: label("rich.cardLocationAllow"), primary: true, disabled: busy, onClick: func() {
						reply(fill("rich.cardLocationNone", "why", label("rich.cardLocationDenied")()), "declined")
					}})
					v.button(buttonProps{key: "chat-card-deny", label: label("rich.cardLocationDeny"), disabled: busy, onClick: func() {
						reply(label("rich.cardLocationNo")(), "declined")
					}})
					if sent == "failed" {
						v.failure(label("rich.cardSendFailed"))
					}
				}
			})
			if !closed && sent != "shared" && sent != "declined" {
				v.note(label("rich.cardLocationOnce"))
			}
		})
	})
}
