package bots

import (
	"slices"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type listMenuItem struct {
	label, trailing string
	danger          bool
	run             func()
}

func listMenuSections(app *state.App, m *Model, task Task, withDelete bool) [][]listMenuItem {
	id, rove, local := task.ID, listRoveRepo.MatchString(task.Repo), task.Machine == nil
	var open, edit, danger []listMenuItem
	if local {
		open = append(open, listMenuItem{label: i18n.Peek("bots.newConversation"), run: func() { openNewConversation(app, m, id) }})
	}
	if !rove {
		open = append(open, listMenuItem{label: i18n.Peek("bots.faceEdit"), run: func() { openLook(app, m, id) }})
	}
	if canGroup(task) {
		open = append(open, listMenuItem{label: i18n.Peek("bots.addToGroup"), run: func() { openInvite(app, m, id) }})
	}
	if !rove && local {
		edit = append(edit, listMenuItem{label: listPeek("roleSave"), run: func() { openSaveRole(app, m, id) }})
	}
	pin := "pin"
	if task.Pinned {
		pin = "unpin"
	}
	edit = append(edit,
		listMenuItem{label: listPeek("rename"), trailing: "r", run: func() { openRename(app, m, id) }},
		listMenuItem{label: listPeek(pin), trailing: "P", run: func() { listPin(app, m, task) }},
	)
	visibility := listMenuItem{label: listPeek("hideBot"), run: func() { listHideBot(app, m, task) }}
	if task.Archived {
		visibility = listMenuItem{label: listPeek("showBot"), run: func() { listShowBot(app, m, task) }}
	}
	danger = append(danger, visibility)
	if withDelete && local {
		danger = append(danger, listMenuItem{label: listPeek("deleteBot"), danger: true, run: func() { openDelete(app, m, id) }})
	}
	return [][]listMenuItem{open, edit, {{label: listPeek("copyId"), run: func() { listCopyID(m, id) }}}, danger}
}

func listFillMenu(menu *ui.Menu, sections [][]listMenuItem) {
	first := true
	for _, section := range sections {
		if len(section) == 0 {
			continue
		}
		if !first {
			menu.Separator()
		}
		first = false
		for _, item := range section {
			row := menu.Item(item.label).OnClick(item.run)
			if item.trailing != "" {
				row.Trailing(item.trailing)
			}
			if item.danger {
				row.Danger()
			}
		}
	}
}

func botMenuItems(app *state.App, m *Model, task Task) []kit.MenuAction {
	listBind(app, m)
	var out []kit.MenuAction
	for _, item := range slices.Concat(listMenuSections(app, m, task, true)...) {
		out = append(out, kit.MenuAction{Label: item.label, Danger: item.danger, Run: item.run})
	}
	return out
}

func listCopyID(m *Model, id string) {
	if m.ctx == nil {
		return
	}
	m.ctx.Clipboard().SetText(id)
	kit.Toast(m.ctx, "success", listPeek("copied", "text", listPeek("whatId")))
}

func listPin(app *state.App, m *Model, task Task) {
	kit.Go(app, 15*time.Second, "task.pin", map[string]any{"taskId": task.ID, "pinned": !task.Pinned}, func(_ struct{}, err error) {
		if err != nil {
			kit.ToastError(m.ctx, err)
		}
		go m.refresh()
	})
}

func openDelete(app *state.App, m *Model, botID string) {
	listBind(app, m)
	task, ok := listAnyBot(m, botID)
	if !ok {
		return
	}
	title := task.Name()
	ask := &listAsk{title: listPeek("deleteBotTitle", "title", title), body: listPeek("deleteBotBody"), busy: ui.NewSignal(false), err: ui.NewSignal("")}
	ask.buttons = []listAskButton{{label: listPeek("deleteBotConfirm"), tone: kit.Danger, stay: true, run: func() {
		if ask.busy.Peek() || !m.claim("botlist-delete-"+botID) {
			return
		}
		ask.busy.Set(true)
		ask.err.Set("")
		kit.Go(app, 60*time.Second, "bots.delete", map[string]any{"taskId": botID}, func(reply struct {
			Trash string `json:"trash"`
		}, err error) {
			m.release("botlist-delete-" + botID)
			ask.busy.Set(false)
			if err != nil {
				ask.err.Set(kit.ErrorText(err))
				if listFor(m).ask.Peek() != ask {
					kit.ToastError(m.ctx, err)
				}
				return
			}
			if listFor(m).ask.Peek() == ask {
				listFor(m).askOpen.Set(false)
			}
			kit.Toast(m.ctx, "success", listPeek("botDeleted", "title", title, "path", reply.Trash))
			go m.refresh()
		})
	}}}
	listShowAsk(m, ask)
}

func listAnyBot(m *Model, id string) (Task, bool) {
	p := m.Payload.Peek()
	for _, t := range slices.Concat(p.Tasks, p.Archived) {
		if t.ID == id && isBot(t) {
			return t, true
		}
	}
	return Task{}, false
}

type listRenameForm struct {
	open, busy       *ui.Signal[bool]
	name, err        *ui.Signal[string]
	taskID, original string
	leaving          bool
}

func (f *listRenameForm) init() {
	f.open = ui.NewSignal(false)
	f.busy = ui.NewSignal(false)
	f.name = ui.NewSignal("")
	f.err = ui.NewSignal("")
}

func openRename(app *state.App, m *Model, botID string) {
	listBind(app, m)
	task, ok := listAnyBot(m, botID)
	if !ok {
		return
	}
	f := &listFor(m).rename
	f.taskID, f.original, f.leaving = botID, task.Title, false
	f.name.Set(task.Title)
	f.err.Set("")
	f.busy.Set(false)
	f.open.Set(true)
}

func listRenameDialog(app *state.App, m *Model, l *listState) {
	f := &l.rename
	ui.Watch(f.open.Get, func(open, was bool) {
		if !was || open || f.leaving || f.name.Peek() == f.original {
			return
		}
		f.open.Set(true)
		listShowAsk(m, &listAsk{title: listPeek("unsavedTitle"), body: listPeek("unsavedBody"), buttons: []listAskButton{
			{label: listPeek("unsavedDiscard"), tone: kit.Danger, run: func() { f.leaving = true; f.open.Set(false) }},
		}})
	})
	title := func() string { return listT("rename") }
	listDialog(app, f.open, title, func() {
		close := func() { f.open.Set(false) }
		blocked := func() bool { return f.busy.Get() || strings.TrimSpace(f.name.Get()) == "" }
		save := func() {
			if blocked() {
				return
			}
			id := f.taskID
			f.busy.Set(true)
			f.err.Set("")
			kit.Go(app, 15*time.Second, "task.rename", map[string]any{"taskId": id, "title": strings.TrimSpace(f.name.Peek())}, func(_ struct{}, err error) {
				if f.taskID != id {
					return
				}
				f.busy.Set(false)
				if err != nil {
					f.err.Set(kit.ErrorText(err))
					return
				}
				f.leaving = true
				f.open.Set(false)
				go m.refresh()
			})
		}
		listDialogHead(app, title, "botlist-rename-close", close)
		ui.TextInput(f.name).OnSubmit(save).Key("botlist-rename-name").Label(listT("rename")).AutoFocus().Style(listInput(app))
		listError(app, f.err.Get)
		listActions(func() {
			listButton(app, "botlist-rename-cancel", func() string { return listT("dialogCancel") }, kit.Neutral, true, nil, func() { f.leaving = true; close() })
			listButton(app, "botlist-rename-save", func() string { return listT("dialogSave") }, kit.Primary, true, blocked, save)
		})
	})
}

type listLookForm struct {
	open   *ui.Signal[bool]
	taskID string
}

func (f *listLookForm) init() { f.open = ui.NewSignal(false) }

type listLookQueue struct {
	sending bool
	next    *avatar.Look
}

func openLook(app *state.App, m *Model, botID string) {
	listBind(app, m)
	f := &listFor(m).look
	f.taskID = botID
	f.open.Set(true)
}

func listSetLook(app *state.App, m *Model, id string, look avatar.Look) {
	m.mu.Lock()
	m.looks[id] = look
	m.mu.Unlock()
	m.LookRev.Update(func(v int) int { return v + 1 })
	l := listFor(m)
	q := l.queue[id]
	if q == nil {
		q = &listLookQueue{}
		l.queue[id] = q
	}
	q.next = &look
	listSendLook(app, m, id, q)
}

func listSendLook(app *state.App, m *Model, id string, q *listLookQueue) {
	if q.sending || q.next == nil {
		return
	}
	look := *q.next
	q.next, q.sending = nil, true
	kit.Go(app, 15*time.Second, "bots.lookSet", map[string]any{"taskId": id, "look": look}, func(_ struct{}, err error) {
		q.sending = false
		if err != nil {
			kit.ToastError(m.ctx, err)
		}
		listSendLook(app, m, id, q)
	})
}

func listLookDialog(app *state.App, m *Model, l *listState) {
	f := &l.look
	title := func() string { return i18n.T("bots.faceEdit") }
	listDialog(app, f.open, title, func() {
		sz := kit.Type(app)
		close := func() { f.open.Set(false) }
		listDialogHead(app, title, "botlist-look-close", close)
		listDialogBody(func() {
			ui.Dynamic(func() {
				_ = m.LookRev.Get()
				_ = m.Payload.Get()
				task, ok := listAnyBot(m, f.taskID)
				if !ok {
					listStr(app, i18n.T("bots.gone"), sz.Body, listMuted)
					return
				}
				ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center), s.NoShrink(true)).Children(func() {
					botAvatar(app, m, task, 112, true)
				})
				if _, own := m.avatarImage(task.ID, "idle"); own {
					listStr(app, listT("faceOwn"), sz.Body, listMuted, s.Wrap(true))
					return
				}
				ui.Column().Style(s.Width(s.Fill), s.MaxHeight(208), s.NoShrink(true)).Children(func() {
					avatar.LookPicker(app.Palette.Get(), task.Repo, m.Look(task.ID), func(look avatar.Look) { listSetLook(app, m, task.ID, look) }, sz)
				})
				listStr(app, i18n.T("bots.faceBring"), sz.Meta, listSubtle, s.Wrap(true))
			})
		})
		listActions(func() {
			listButton(app, "botlist-look-done", func() string { return listT("dialogClose") }, kit.Primary, true, nil, close)
		})
	})
}
