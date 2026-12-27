package bots

import (
	"slices"
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type botsideInvite struct {
	open *ui.Signal[bool]
	bot  Task
	pick *ui.Signal[string]
	busy *ui.Signal[bool]
	err  *ui.Signal[string]
}

func (v *botsideInvite) init() {
	v.open = ui.NewSignal(false)
	v.pick = ui.NewSignal("")
	v.busy = ui.NewSignal(false)
	v.err = ui.NewSignal("")
}

type botsideDissolve struct {
	open  *ui.Signal[bool]
	group BotGroup
	busy  *ui.Signal[bool]
	err   *ui.Signal[string]
}

func (v *botsideDissolve) init() {
	v.open = ui.NewSignal(false)
	v.busy = ui.NewSignal(false)
	v.err = ui.NewSignal("")
}

type botsideOwner struct {
	open *ui.Signal[bool]
	look *ui.Signal[avatar.Look]
	read bool
}

func (v *botsideOwner) init() {
	v.open = ui.NewSignal(false)
	v.look = ui.NewSignalFunc(avatar.Look{}, nil)
}

func botsideChoices(groups []BotGroup, taskID string) (joined, open []BotGroup) {
	for _, g := range groups {
		if slices.ContainsFunc(g.Members, func(m GroupMember) bool { return m.TaskID == taskID }) {
			joined = append(joined, g)
		} else if len(g.Members) < botsideLimit {
			open = append(open, g)
		}
	}
	return
}

func openInvite(app *state.App, m *Model, botID string) {
	botsideBind(m)
	task, ok := botsideTask(m, botID)
	if !ok {
		return
	}
	v := &botside(m).invite
	v.bot = task
	v.pick.Set("")
	v.err.Set("")
	if m.GroupsLoaded.Peek() && m.GroupsErr.Peek() == "" {
		if _, open := botsideChoices(m.GroupList.Peek(), botID); len(open) == 0 {
			openGroupDialog(app, m, "", []string{botID})
			return
		}
	}
	m.refreshGroups()
	v.open.Set(true)
}

func botsideJoin(app *state.App, m *Model, g BotGroup) {
	v := &botside(m).invite
	if v.busy.Peek() {
		return
	}
	members := make([]map[string]any, 0, len(g.Members)+1)
	for _, mem := range g.Members {
		members = append(members, map[string]any{"id": mem.ID, "taskId": mem.TaskID})
	}
	members = append(members, map[string]any{"id": botID(v.bot), "taskId": v.bot.ID})
	v.busy.Set(true)
	v.err.Set("")
	args := map[string]any{"id": g.ID, "updated": g.Updated, "name": g.Name, "members": members}
	kit.Go(app, botsideTimeout, "bots.groupSave", args, func(next BotGroup, err error) {
		v.busy.Set(false)
		if err != nil {
			m.refreshGroups()
			v.err.Set(btPeek("botside.groupSaveError"))
			if !v.open.Peek() {
				botsideToast(m, "error", btPeek("botside.groupSaveError"))
			}
			return
		}
		v.open.Set(false)
		m.refreshGroups()
		botsideOpenGroup(app, m, next.ID)
	})
}

func botsideInviteDialog(app *state.App, m *Model) {
	v := &botside(m).invite
	sz := kit.Type(app)
	title := func() string { return bt("botside.inviteTitle", "name", v.bot.Name()) }
	kit.Dialog(v.open, func(panel ui.Element) {
		panel.Label(title).Style(kit.Panel(app, 440), s.Gap(12), s.MaxHeight(s.Percent(85)))
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
			botsideText(app, title, sz.Display, botsideInk, s.FontWeight(s.Semibold), s.Grow(1), s.MinWidth(0), s.Wrap(true))
			kit.CloseButton(app, "botside-invite-close", func() { v.open.Set(false) })
		})
		ui.Dynamic(func() {
			_ = m.GroupList.Get()
			_ = m.LookRev.Get()
			_ = m.Payload.Get()
			loaded := m.GroupsLoaded.Get()
			failed := m.GroupsErr.Get()
			picked := v.pick.Get()
			busy := v.busy.Get()
			joined, open := botsideChoices(m.GroupList.Peek(), v.bot.ID)
			switch {
			case !loaded:
				ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center), s.Padding(16)).Children(func() { ui.Spinner() })
			case failed != "" && len(m.GroupList.Peek()) == 0:
				kit.Empty(app, kit.EmptyProps{Error: failed, Retry: func() { m.refreshGroups() }, Key: "botside-invite-retry"})
			default:
				ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(300), s.MinHeight(0), s.Shrink(1)).Children(func() {
					ui.Column().Style(s.Width(s.Fill)).Children(func() {
						for _, g := range open {
							group := g
							botsideCheckRow(app, botsidePick{
								key: "botside-invite:" + group.ID, name: group.Name, checked: picked == group.ID, disabled: busy,
								toggle: func() {
									if v.pick.Peek() == group.ID {
										v.pick.Set("")
									} else {
										v.pick.Set(group.ID)
									}
								},
								icon: func() { groupFace(app, m, group, 32) },
								right: func() {
									botsideText(app, kit.Fixed(strconv.Itoa(len(group.Members))+"/"+strconv.Itoa(botsideLimit)), sz.Meta, botsideSubtle)
								},
							})
						}
					})
				})
			}
			if len(joined) > 0 {
				names := make([]string, len(joined))
				for i, g := range joined {
					names[i] = g.Name
				}
				botsideText(app, kit.Fixed(bt("botside.alreadyIn", "names", strings.Join(names, " · "))), sz.Meta, botsideSubtle, s.Wrap(true))
			}
			if len(open) > 0 {
				botsideText(app, kit.Fixed(bt("botside.joinNote", "name", v.bot.Name())), sz.Body, botsideMuted, s.Wrap(true))
			}
			ui.Row().Style(s.Width(s.Fill)).Children(func() {
				kit.Button(app, kit.ButtonProps{Key: "botside-invite-new",
					Label: func() string { return bt("botside.newGroupWith", "name", v.bot.Name()) },
					OnClick: func() {
						v.open.Set(false)
						openGroupDialog(app, m, "", []string{v.bot.ID})
					}})
			})
			if msg := v.err.Get(); msg != "" {
				botsideText(app, kit.Fixed(msg), sz.Meta, botsideError, s.Wrap(true))
			}
			if len(open) > 0 {
				ui.Row().Style(s.Width(s.Fill), s.Justify(s.End), s.Gap(8)).Children(func() {
					kit.Button(app, kit.ButtonProps{Key: "botside-invite-cancel", Label: btf("botside.cancel"), OnClick: func() { v.open.Set(false) }})
					i := slices.IndexFunc(open, func(g BotGroup) bool { return g.ID == picked })
					kit.Button(app, kit.ButtonProps{Key: "botside-invite-join", Label: btf("botside.join"), Tone: kit.Primary,
						Disabled: func() bool { return busy || i < 0 },
						OnClick: func() {
							if i >= 0 {
								botsideJoin(app, m, open[i])
							}
						}})
				})
			}
		})
	})
}

func groupMenuItems(app *state.App, m *Model, g BotGroup) []kit.MenuAction {
	return []kit.MenuAction{
		{Label: i18n.Peek("botside.openGroup"), Run: func() { botsideOpenGroup(app, m, g.ID) }},
		{Label: i18n.Peek("bots.editGroup"), Run: func() { openGroupDialog(app, m, g.ID, nil) }},
		{Label: i18n.Peek("bots.dissolve"), Danger: true, Run: func() { botsideAskDissolve(m, g) }},
	}
}

func botsideAskDissolve(m *Model, g BotGroup) {
	botsideBind(m)
	v := &botside(m).dissolve
	v.group = g
	v.err.Set("")
	v.busy.Set(false)
	v.open.Set(true)
}

func botsideDissolveNow(app *state.App, m *Model) {
	v := &botside(m).dissolve
	if v.busy.Peek() {
		return
	}
	g := v.group
	v.busy.Set(true)
	v.err.Set("")
	kit.Go(app, botsideTimeout, "bots.groupDelete", map[string]any{"id": g.ID, "updated": g.Updated}, func(_ struct{}, err error) {
		if v.group.ID == g.ID {
			v.busy.Set(false)
		}
		if err != nil {
			if v.open.Peek() && v.group.ID == g.ID {
				v.err.Set(btPeek("botside.dissolveError"))
			} else {
				botsideToast(m, "error", btPeek("botside.dissolveError"))
			}
			m.refreshGroups()
			return
		}
		v.open.Set(false)
		st := botside(m)
		delete(st.searches, g.ID)
		delete(st.boards, g.ID)
		if m.GroupID.Peek() == g.ID {
			m.SideOpen.Set(false)
			m.CloseGroup()
		}
		m.GroupList.Set(slices.DeleteFunc(slices.Clone(m.GroupList.Peek()), func(x BotGroup) bool { return x.ID == g.ID }))
		m.refreshGroups()
	})
}

func botsideDissolveDialog(app *state.App, m *Model) {
	v := &botside(m).dissolve
	sz := kit.Type(app)
	title := func() string { return bt("botside.dissolveTitle", "name", v.group.Name) }
	kit.Dialog(v.open, func(panel ui.Element) {
		panel.Role(ui.RoleAlertDialog).Label(title).Style(kit.Panel(app, 420))
		botsideText(app, title, sz.Title, botsideInk, s.FontWeight(s.Semibold), s.Wrap(true))
		botsideText(app, btf("botside.dissolveBody"), sz.Body, botsideMuted, s.Wrap(true))
		ui.Dynamic(func() {
			if msg := v.err.Get(); msg != "" {
				botsideText(app, kit.Fixed(msg), sz.Meta, botsideError, s.Wrap(true))
			}
		})
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.End), s.Gap(8)).Children(func() {
			kit.Button(app, kit.ButtonProps{Key: "botside-dissolve-cancel", Label: btf("botside.cancel"), OnClick: func() { v.open.Set(false) }})
			kit.Button(app, kit.ButtonProps{Key: "botside-dissolve-confirm", Label: btf("botside.dissolveConfirm"), Tone: kit.Danger,
				Disabled: v.busy.Get, OnClick: func() { botsideDissolveNow(app, m) }}).AutoFocus()
		})
	})
}

func botsideLoadOwner(app *state.App, m *Model) {
	v := &botside(m).owner
	if v.read || !app.IsOpen() {
		return
	}
	v.read = true
	kit.Go(app, botsideTimeout, "bots.ownerLook", map[string]any{}, func(reply struct {
		Look *avatar.Look `json:"look"`
	}, err error) {
		if err != nil {
			v.read = false
			return
		}
		if reply.Look != nil {
			v.look.Set(*reply.Look)
		}
	})
}

func botsideOwnerProps(look avatar.Look, size float32, ring s.Color) avatar.Props {
	if lookEmpty(look) {
		look = avatar.Look{Character: "fred"}
	}
	return avatar.Props{Look: look, Size: size, Ring: ring, Still: true}
}

func botsideSetOwner(app *state.App, m *Model, look *avatar.Look) {
	v := &botside(m).owner
	next := avatar.Look{}
	if look != nil {
		next = *look
	}
	v.look.Set(next)
	kit.Go(app, botsideTimeout, "bots.ownerLookSet", map[string]any{"look": look}, func(_ struct{}, err error) {
		if err != nil {
			botsideToast(m, "error", kit.ErrorText(err))
		}
	})
}

func botsideOwnerDialog(app *state.App, m *Model) {
	v := &botside(m).owner
	sz := kit.Type(app)
	kit.Dialog(v.open, func(panel ui.Element) {
		panel.Label(btf("botside.ownerFace")).Style(kit.Panel(app, 420), s.Gap(12), s.MaxHeight(s.Percent(85)))
		botsideText(app, btf("botside.ownerFace"), sz.Display, botsideInk, s.FontWeight(s.Semibold))
		ui.ScrollView().Style(s.Width(s.Fill), s.MinHeight(0), s.Shrink(1)).Children(func() {
			ui.Dynamic(func() {
				look := v.look.Get()
				pal := app.Palette.Get()
				ui.Column().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(12)).Children(func() {
					p := botsideOwnerProps(look, 112, pal.Sidebar)
					p.Still, p.Lively, p.Follow = false, true, true
					avatar.View(p)
					avatar.LookPicker(theme.Palette(pal), "", botsideOwnerProps(look, 112, pal.Sidebar).Look,
						func(next avatar.Look) { botsideSetOwner(app, m, &next) }, sz)
				})
			})
		})
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.End), s.Gap(8)).Children(func() {
			kit.Button(app, kit.ButtonProps{Key: "botside-owner-reset", Label: btf("botside.ownerFaceReset"),
				Disabled: func() bool { return lookEmpty(v.look.Get()) }, OnClick: func() { botsideSetOwner(app, m, nil) }})
			kit.Button(app, kit.ButtonProps{Key: "botside-owner-close", Label: btf("botside.close"), Tone: kit.Primary, OnClick: func() { v.open.Set(false) }})
		})
	})
}

func groupDialogs(app *state.App, m *Model) {
	botsideBind(m)
	botsideWatchNewBot(app, m)
	botsideGroupDialog(app, m)
	botsideInviteDialog(app, m)
	botsideDissolveDialog(app, m)
	botsideOwnerDialog(app, m)
}
