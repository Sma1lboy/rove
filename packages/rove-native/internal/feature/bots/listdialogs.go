package bots

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type listAskButton struct {
	label string
	tone  kit.Tone
	stay  bool
	run   func()
}

type listAsk struct {
	title, body string
	buttons     []listAskButton
	busy        *ui.Signal[bool]
	err         *ui.Signal[string]
}

func listShowAsk(m *Model, ask *listAsk) {
	l := listFor(m)
	if ask.busy == nil {
		ask.busy = ui.NewSignal(false)
		ask.err = ui.NewSignal("")
	}
	l.ask.Set(ask)
	l.askOpen.Set(true)
}

func botDialogs(app *state.App, m *Model) {
	l := listBind(app, m)
	listNewDialog(app, m, l)
	listRoleDialog(app, m, l)
	listRenameDialog(app, m, l)
	listLookDialog(app, m, l)
	listAskDialog(app, l)
}

func listAskDialog(app *state.App, l *listState) {
	title := func() string {
		if ask := l.ask.Get(); ask != nil {
			return ask.title
		}
		return ""
	}
	listDialog(app, l.askOpen, title, func() {
		sz := kit.Type(app)
		ui.DynamicOn(l.ask.Get, func(ask *listAsk) {
			if ask == nil {
				return
			}
			listDialogHead(app, kit.Fixed(ask.title), "botlist-ask-close", func() { l.askOpen.Set(false) })
			listDialogBody(func() {
				listStr(app, ask.body, sz.Body, listMuted, s.Wrap(true), s.LineHeight(1.45))
				listError(app, ask.err.Get)
			})
			listActions(func() {
				listButton(app, "botlist-ask-cancel", func() string { return listT("dialogCancel") }, kit.Neutral, true, nil, func() { l.askOpen.Set(false) })
				for i, button := range ask.buttons {
					el := listButton(app, "botlist-ask-"+itoa(i), kit.Fixed(button.label), button.tone, true, ask.busy.Get, func() {
						if !button.stay {
							l.askOpen.Set(false)
						}
						button.run()
					})
					if i == 0 {
						el.AutoFocus()
					}
				}
			})
		})
	})
}
