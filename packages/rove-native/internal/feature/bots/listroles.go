package bots

import (
	"slices"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type listRoleForm struct {
	open          *ui.Signal[bool]
	name, purpose *ui.Signal[string]
	busy          *ui.Signal[bool]
	removing      *ui.Signal[bool]
	err           *ui.Signal[string]

	id, from, taskID, heading, original string
	drafts                              map[string][2]string
	done                                func()
}

func (f *listRoleForm) init() {
	f.open = ui.NewSignal(false)
	f.name = ui.NewSignal("")
	f.purpose = ui.NewSignal("")
	f.busy = ui.NewSignal(false)
	f.removing = ui.NewSignal(false)
	f.err = ui.NewSignal("")
	f.drafts = map[string][2]string{}
}

func (f *listRoleForm) key() string {
	if f.id != "" {
		return f.id
	}
	return "from/" + f.taskID
}

type listRolesReply struct {
	Roles []listRole `json:"roles"`
	Role  listRole   `json:"role"`
}

func listLoadRoles(app *state.App, m *Model) {
	l := listFor(m)
	kit.Go(app, 15*time.Second, "bots.roles", map[string]any{}, func(reply listRolesReply, err error) {
		l.rolesFailed.Set(err != nil)
		if err == nil {
			l.roles.Set(reply.Roles)
		}
	})
}

func listKeepRole(app *state.App, m *Model, id, name, purpose string, done func(listRole, error)) {
	l := listFor(m)
	args := map[string]any{"name": name, "purpose": purpose}
	if id != "" {
		args["id"] = id
	}
	kit.Go(app, 20*time.Second, "bots.roleSave", args, func(reply listRolesReply, err error) {
		if err == nil {
			l.roles.Set(reply.Roles)
			l.rolesFailed.Set(false)
			key := "roleSaved"
			if id != "" {
				key = "roleUpdated"
			}
			kit.Toast(m.ctx, "", listPeek(key, "name", reply.Role.Name))
		}
		done(reply.Role, err)
	})
}

func listOpenRole(m *Model, id, name, purpose, from, taskID, heading string, done func()) {
	f := &listFor(m).role
	f.id, f.from, f.taskID, f.heading, f.original, f.done = id, from, taskID, heading, name, done
	if draft, ok := f.drafts[f.key()]; ok {
		name, purpose = draft[0], draft[1]
	}
	f.name.Set(name)
	f.purpose.Set(purpose)
	f.err.Set("")
	f.busy.Set(false)
	f.removing.Set(false)
	f.open.Set(true)
}

func openSaveRole(app *state.App, m *Model, botID string) {
	task, ok := m.botByID(botID)
	if !ok {
		return
	}
	listBind(app, m)
	name := task.Name()
	kit.Go(app, 20*time.Second, "bots.rolePurpose", map[string]any{"taskId": botID}, func(reply struct {
		Purpose string  `json:"purpose"`
		Heading *string `json:"heading"`
	}, err error) {
		if err != nil {
			kit.Toast(m.ctx, "error", kit.ErrorText(err))
			return
		}
		heading := ""
		if reply.Heading != nil {
			heading = *reply.Heading
		}
		listOpenRole(m, "", name, reply.Purpose, name, botID, heading, nil)
	})
}

func listRoleDialog(app *state.App, m *Model, l *listState) {
	f := &l.role
	ui.Watch(f.open.Get, func(open, was bool) {
		if was && !open && f.done != nil {
			done := f.done
			f.done = nil
			done()
		}
	})
	title := func() string {
		if f.id != "" {
			return listT("roleEditTitle")
		}
		return listT("roleSaveTitle")
	}
	listDialog(app, f.open, title, func() {
		sz := kit.Type(app)
		keep := func() { f.drafts[f.key()] = [2]string{f.name.Peek(), f.purpose.Peek()} }
		called := func() string { return strings.TrimSpace(f.name.Get()) }
		taken := func() bool {
			return slices.ContainsFunc(l.roles.Get(), func(r listRole) bool { return r.ID != f.id && strings.EqualFold(r.Name, called()) })
		}
		blocked := func() bool {
			return f.busy.Get() || l.rolesFailed.Get() || taken() || called() == "" || strings.TrimSpace(f.purpose.Get()) == ""
		}
		run := func(send func(finish func(error))) {
			key := f.key()
			f.busy.Set(true)
			f.err.Set("")
			send(func(err error) {
				if err != nil {
					f.busy.Set(false)
					f.err.Set(kit.ErrorText(err))
					return
				}
				delete(f.drafts, key)
				f.open.Set(false)
			})
		}
		save := func() {
			if blocked() {
				return
			}
			run(func(finish func(error)) {
				listKeepRole(app, m, f.id, f.name.Peek(), f.purpose.Peek(), func(_ listRole, err error) { finish(err) })
			})
		}
		listDialogHead(app, title, "botlist-role-close", func() { f.open.Set(false) })
		listDialogBody(func() {
			ui.TextInput(f.name).MaxLength(80).Placeholder(func() string { return listT("roleName") }).
				OnChange(keep).OnSubmit(save).
				Key("botlist-role-name").Label(listT("roleName")).AutoFocus().Style(listInput(app))
			ui.TextArea(f.purpose).MaxLength(2000).Lines(5, 8).Placeholder(func() string { return i18n.T("bots.purpose") }).
				OnChange(keep).Key("botlist-role-purpose").Label(func() string { return i18n.T("bots.purpose") }).Style(listArea(app))
			listStr(app, listRoleNote(f), sz.Meta, listMuted, s.Wrap(true))
			listError(app, func() string {
				switch {
				case l.rolesFailed.Get():
					return listT("roleBlocked")
				case taken():
					return listT("roleTaken", "name", called())
				}
				return f.err.Get()
			})
		})
		ui.DynamicOn(f.removing.Get, func(removing bool) {
			if removing {
				listStr(app, listT("roleRemoveBody", "name", f.original), sz.Meta, listMuted, s.Wrap(true))
				listActions(func() {
					listButton(app, "botlist-role-keep", func() string { return listT("dialogCancel") }, kit.Neutral, true, nil, func() { f.removing.Set(false) })
					listButton(app, "botlist-role-remove", func() string { return listT("roleRemove") }, kit.Danger, true, f.busy.Get, func() {
						name := f.original
						run(func(finish func(error)) {
							kit.Go(app, 20*time.Second, "bots.roleDelete", map[string]any{"id": f.id}, func(reply listRolesReply, err error) {
								if err == nil {
									l.roles.Set(reply.Roles)
									kit.Toast(m.ctx, "", listPeek("roleRemoved", "name", name))
								}
								finish(err)
							})
						})
					})
				})
				return
			}
			listActions(func() {
				if f.id != "" {
					kit.Link(app, "botlist-role-ask-remove", func() string { return listT("roleRemove") }, func() { f.removing.Set(true) }, listErrorColor)
					ui.Box().Style(s.Grow(1))
				}
				listButton(app, "botlist-role-cancel", func() string { return listT("dialogCancel") }, kit.Neutral, true, nil, func() {
					listDiscardRole(m, f)
				})
				listButton(app, "botlist-role-save", func() string { return listT("dialogSave") }, kit.Primary, true, blocked, save)
			})
		})
	})
}

func listRoleNote(f *listRoleForm) string {
	if f.id != "" || f.from == "" {
		return listPeek("roleKeepsEdit")
	}
	found := listPeek("roleNotFound", "name", f.from)
	if f.heading != "" {
		found = listPeek("roleFound", "name", f.from, "heading", f.heading)
	}
	return found + " " + listPeek("roleKeeps", "name", f.from)
}

func listDiscardRole(m *Model, f *listRoleForm) {
	key := f.key()
	draft, dirty := f.drafts[key]
	delete(f.drafts, key)
	id, from, taskID, heading, original, done := f.id, f.from, f.taskID, f.heading, f.original, f.done
	f.open.Set(false)
	if !dirty {
		return
	}
	kit.ToastAction(m.ctx, "", listPeek("unsavedDropped"), listPeek("unsavedRestore"), func() {
		if _, again := f.drafts[key]; !again {
			f.drafts[key] = draft
		}
		listOpenRole(m, id, original, "", from, taskID, heading, done)
	})
}
