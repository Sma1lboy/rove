package bots

import (
	"slices"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const listRolesShown = 3

type listNewForm struct {
	open                     *ui.Signal[bool]
	step                     *ui.Signal[string]
	name, purpose            *ui.Signal[string]
	look                     *ui.Signal[avatar.Look]
	checkins, asks           *ui.Signal[bool]
	lookOpen, allRoles, busy *ui.Signal[bool]
	err, given               *ui.Signal[string]
	github                   *ui.Signal[*string]

	start           listStart
	slotID          string
	drafts, shipped map[string]listDraft
	engines         listEnginePick
}

func (f *listNewForm) init() {
	f.open = ui.NewSignal(false)
	f.step = ui.NewSignal("")
	f.name = ui.NewSignal("")
	f.purpose = ui.NewSignal("")
	f.look = ui.NewSignalFunc(listFirstLook, nil)
	f.checkins = ui.NewSignal(true)
	f.asks = ui.NewSignal(false)
	f.lookOpen = ui.NewSignal(false)
	f.allRoles = ui.NewSignal(false)
	f.busy = ui.NewSignal(false)
	f.given = ui.NewSignal("")
	f.err = ui.NewSignal("")
	f.github = ui.NewSignal[*string](nil)
	f.drafts = map[string]listDraft{}
	f.shipped = map[string]listDraft{}
	f.engines.init()
}

func (f *listNewForm) slot() string { return f.slotID }

func (f *listNewForm) current() listDraft {
	return listDraft{Name: f.name.Peek(), Purpose: f.purpose.Peek(), Look: f.look.Peek(), Checkins: f.checkins.Peek(), Asks: f.asks.Peek()}
}

func (f *listNewForm) store() {
	if f.step.Peek() != "" {
		f.drafts[f.slot()] = f.current()
	}
}

func listTouched(now, shipped listDraft) bool {
	return now.Name != shipped.Name || now.Purpose != shipped.Purpose || !listSameLook(now.Look, shipped.Look) ||
		now.Checkins != shipped.Checkins || now.Asks != shipped.Asks
}

func listSameLook(a, b avatar.Look) bool {
	return a.Shape == b.Shape && a.Color == b.Color && a.Face == b.Face && a.Character == b.Character && a.Hair == b.Hair && slices.Equal(a.Acc, b.Acc)
}

func listPickStart(m *Model, start listStart) {
	f := &listFor(m).form
	f.store()
	f.start = start
	slot := start.id
	if start.mine != nil {
		slot = start.mine.ID
	}
	f.slotID = slot
	defaults := listDefaults(m, start)
	next := defaults
	if saved, ok := f.drafts[slot]; ok {
		if old := f.shipped[slot]; listTouched(saved, old) {
			if saved.Name != old.Name {
				next.Name = saved.Name
			}
			if saved.Purpose != old.Purpose {
				next.Purpose = saved.Purpose
			}
			if !listSameLook(saved.Look, old.Look) {
				next.Look = saved.Look
			}
			next.Checkins, next.Asks = saved.Checkins, saved.Asks
		}
	}
	f.shipped[slot] = defaults
	f.given.Set(defaults.Purpose)
	listSetDraft(f, next)
	f.lookOpen.Set(false)
	f.err.Set("")
	f.step.Set(slot)
}

func listSetDraft(f *listNewForm, d listDraft) {
	f.name.Set(d.Name)
	f.purpose.Set(d.Purpose)
	f.look.Set(d.Look)
	f.checkins.Set(d.Checkins)
	f.asks.Set(d.Asks)
}

func listOpenDialog(app *state.App, m *Model) *listNewForm {
	l := listBind(app, m)
	f := &l.form
	m.ensureEngines()
	listLoadRoles(app, m)
	listLoadEngines(app, f)
	kit.Go(app, 15*time.Second, "github.status", map[string]any{}, func(reply struct {
		Status *struct {
			Account *string `json:"account"`
		} `json:"status"`
	}, err error) {
		if err != nil {
			return
		}
		account := ""
		if reply.Status != nil && reply.Status.Account != nil {
			account = *reply.Status.Account
		}
		f.github.Set(&account)
	})
	f.store()
	f.step.Set("")
	f.allRoles.Set(false)
	f.open.Set(true)
	return f
}

func openNewBot(app *state.App, m *Model, first string) {
	listOpenDialog(app, m)
	if first == "" {
		return
	}
	start := listStart{id: first}
	l := listFor(m)
	if first != "own" && first != "rove" && !slices.Contains(listRoleIDs, first) {
		i := slices.IndexFunc(l.roles.Peek(), func(r listRole) bool { return r.ID == first })
		if i < 0 {
			return
		}
		role := l.roles.Peek()[i]
		start = listStart{id: "own", mine: &role}
	}
	listPickStart(m, start)
}

func openNewBotStart(app *state.App, m *Model, start listStart) {
	listOpenDialog(app, m)
	listPickStart(m, start)
}

func listNewDialog(app *state.App, m *Model, l *listState) {
	f := &l.form
	ui.Watch(f.open.Get, func(open, was bool) {
		if was && !open {
			f.store()
			f.step.Set("")
		}
	})
	title := func() string {
		if len(listBots(m.Payload.Get(), false)) > 0 {
			return i18n.T("bots.fresh")
		}
		return listT("first")
	}
	listDialog(app, f.open, title, func() {
		listDialogHead(app, title, "botlist-new-close", func() { f.open.Set(false) })
		ui.DynamicOn(f.step.Get, func(step string) {
			if step == "" {
				listStarts(app, m, l)
				return
			}
			listForm(app, m, l)
		})
	})
}

func listStarts(app *state.App, m *Model, l *listState) {
	f := &l.form
	sz := kit.Type(app)
	listDialogBody(func() {
		listStr(app, listT("starts"), sz.Body, listMuted, s.Wrap(true))
		listError(app, func() string {
			if l.rolesFailed.Get() {
				return listT("roleUnread")
			}
			return ""
		})
		ui.Dynamic(func() {
			p := m.Payload.Get()
			_ = m.LookRev.Get()
			roles := l.roles.Get()
			if l.rolesFailed.Get() {
				roles = nil
			}
			all := f.allRoles.Get()
			looks := listRoleLooks(len(roles), listWorn(m, p))
			head := func(key string) {
				listStr(app, listT(key), sz.Meta, listMuted, s.FontWeight(s.Medium), s.PaddingX(8), s.PaddingTop(4))
			}
			row := func(key, face string, look avatar.Look, name, sub string, lines int, pick func()) ui.Element {
				el := ui.Row().Key("botlist-start-"+key).Style(s.Grow(1), s.MinWidth(0), s.Gap(8), s.Padding(7), s.Align(s.Center), listHover(app, 8, nil))
				listPress(el, pick).Label(name).Children(func() {
					listAvatar(app, face, look, 32, app.Palette.Get().Sidebar, false)
					ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
						listStr(app, name, sz.Body, listInk, s.SingleLine(true))
						listStr(app, sub, sz.Meta, listSubtle, s.Wrap(lines > 1), s.SingleLine(lines == 1), s.MaxLines(lines))
					})
				})
				return el
			}
			ready := func(id string) {
				row(id, id, listLooks[id], listRoleName(id), listPeek("roleFor_"+id), 2, func() { listPickStart(m, listStart{id: id}) })
			}
			own := func() {
				row("own", "", avatar.Look{}, listPeek("own"), listPeek("ownHint"), 2, func() { listPickStart(m, listStart{id: "own"}) })
			}
			ui.Column().Style(s.Width(s.Fill), s.MarginX(-8), s.Gap(2)).Children(func() {
				if len(roles) > 0 {
					head("roleMine")
				}
				for i := len(roles) - 1; i >= 0; i-- {
					if !all && len(roles)-1-i >= listRolesShown {
						break
					}
					role, look := roles[i], looks[i]
					ui.Row().Key("botlist-saved-"+role.ID).Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
						row(role.ID, role.ID, look, role.Name, role.Purpose, 1, func() {
							listPickStart(m, listStart{id: "own", mine: &role, look: look})
						})
						label := func() string { return listT("roleEdit", "name", role.Name) }
						ui.Box().Style(s.MarginRight(8), s.NoShrink(true)).Children(func() {
							kit.IconButton(app, kit.IconButtonProps{Key: "botlist-role-edit-" + role.ID, Icon: "pencil", Label: label, OnClick: func() {
								f.open.Set(false)
								listOpenRole(m, role.ID, role.Name, role.Purpose, "", "", "", func() { openNewBot(app, m, "") })
							}})
						})
					})
				}
				if len(roles) > listRolesShown {
					label := listPeek("roleAll", "count", itoa(len(roles)))
					if all {
						label = listPeek("roleFewer")
					}
					ui.Row().Style(s.PaddingX(2)).Children(func() {
						kit.Link(app, "botlist-roles-more", kit.Fixed(label), func() { f.allRoles.Set(!all) })
					})
				}
				if len(roles) > 0 {
					head("roleOther")
					own()
				}
				if !listHasRove(listBots(p, false)) {
					row("rove", "rove", avatar.Look{}, "Rove", listPeek("roveHint"), 2, func() { listPickStart(m, listStart{id: "rove"}) })
				}
				for _, id := range listRoleIDs {
					ready(id)
				}
				if len(roles) == 0 {
					own()
				}
			})
		})
	})
	listActions(func() {
		listButton(app, "botlist-new-cancel", func() string { return listT("dialogCancel") }, kit.Neutral, true, nil, func() { f.open.Set(false) })
	})
}
