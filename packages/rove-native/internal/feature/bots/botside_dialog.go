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

type botsideGroupForm struct {
	open   *ui.Signal[bool]
	name   *ui.Signal[string]
	rev    *ui.Signal[int]
	busy   *ui.Signal[bool]
	err    *ui.Signal[string]
	edit   *BotGroup
	picks  []string
	dirty  bool
	serial int
}

func (f *botsideGroupForm) init() {
	f.open = ui.NewSignal(false)
	f.name = ui.NewSignal("")
	f.rev = ui.NewSignal(0)
	f.busy = ui.NewSignal(false)
	f.err = ui.NewSignal("")
}

type botsidePending struct {
	known map[string]bool
	until time.Time
}

func (f *botsideGroupForm) bump() { f.rev.Update(func(v int) int { return v + 1 }) }

func (f *botsideGroupForm) editID() string {
	if f.edit == nil {
		return ""
	}
	return f.edit.ID
}

func openGroupDialog(app *state.App, m *Model, editID string, preselect []string) {
	botsideBind(m)
	f := &botside(m).group
	var group *BotGroup
	if editID != "" {
		if g, ok := botsideFindGroup(m, editID); ok {
			group = &g
		} else {
			botsideToast(m, "error", btPeek("botside.groupGone"))
			return
		}
	}
	keep := f.dirty && f.editID() == editID && len(preselect) == 0 &&
		(group == nil || f.edit.Updated == group.Updated)
	if !keep {
		name := ""
		if f.dirty && editID == "" && f.edit == nil {
			name = f.name.Peek()
		}
		f.edit = group
		f.serial++
		f.picks = slices.Clone(preselect)
		if group != nil {
			name = group.Name
			for _, mem := range group.Members {
				f.picks = append(f.picks, mem.TaskID)
			}
		}
		f.name.Set(name)
		f.err.Set("")
		f.busy.Set(false)
		f.dirty = false
		f.bump()
	}
	f.open.Set(true)
}

func botsideFindGroup(m *Model, id string) (BotGroup, bool) {
	if th := m.Thread.Peek(); th.Group.ID == id {
		return th.Group, true
	}
	return m.findGroup(id)
}

type botsideForm struct {
	bots     []Task
	selected []Task
	gone     []GroupMember
	arriving int
}

func botsideFormRead(m *Model, f *botsideGroupForm) botsideForm {
	out := botsideForm{bots: botsideGroupable(m)}
	slices.SortStableFunc(out.bots, func(a, b Task) int {
		ra, rb := slices.Index(f.picks, a.ID) >= 0, slices.Index(f.picks, b.ID) >= 0
		if f.edit != nil {
			return 0
		}
		switch {
		case ra == rb:
			return 0
		case ra:
			return -1
		}
		return 1
	})
	for _, id := range f.picks {
		if i := slices.IndexFunc(out.bots, func(t Task) bool { return t.ID == id }); i >= 0 {
			out.selected = append(out.selected, out.bots[i])
		} else if f.edit == nil {
			out.arriving++
		}
	}
	if f.edit != nil {
		for _, mem := range f.edit.Members {
			if slices.Contains(f.picks, mem.TaskID) && !slices.ContainsFunc(out.bots, func(t Task) bool { return t.ID == mem.TaskID }) {
				out.gone = append(out.gone, mem)
			}
		}
	}
	return out
}

func (v botsideForm) suggested() string {
	names := make([]string, len(v.selected))
	for i, t := range v.selected {
		names[i] = t.Name()
	}
	out := []rune(strings.Join(names, " · "))
	return string(out[:min(len(out), 100)])
}

func (v botsideForm) ready() bool {
	return len(v.gone) == 0 && len(v.selected) >= 2 && len(v.selected) <= botsideLimit
}

func botsideToggle(f *botsideGroupForm, id string) {
	if i := slices.Index(f.picks, id); i >= 0 {
		f.picks = slices.Delete(f.picks, i, i+1)
	} else {
		f.picks = append(f.picks, id)
	}
	f.dirty = true
	f.bump()
}

func botsideSave(app *state.App, m *Model) {
	f := &botside(m).group
	view := botsideFormRead(m, f)
	if f.busy.Peek() || !view.ready() {
		return
	}
	name := strings.TrimSpace(f.name.Peek())
	if name == "" {
		name = view.suggested()
	}
	members := make([]map[string]any, len(view.selected))
	for i, t := range view.selected {
		members[i] = map[string]any{"id": botID(t), "taskId": t.ID}
	}
	args := map[string]any{"name": name, "members": members}
	editing := f.edit != nil
	if editing {
		args["id"], args["updated"] = f.edit.ID, f.edit.Updated
	}
	f.busy.Set(true)
	f.err.Set("")
	serial := f.serial
	kit.Go(app, botsideTimeout, "bots.groupSave", args, func(next BotGroup, err error) {
		if f.serial != serial {
			m.refreshGroups()
			return
		}
		f.busy.Set(false)
		if err != nil {
			f.err.Set(btPeek("botside.groupSaveError"))
			if !f.open.Peek() {
				botsideToast(m, "error", btPeek("botside.groupSaveError"))
			}
			return
		}
		f.dirty = false
		f.serial++
		f.open.Set(false)
		m.refreshGroups()
		if !editing {
			botsideOpenGroup(app, m, next.ID)
		} else if m.GroupID.Peek() == next.ID {
			m.loadGroup(next.ID, false)
		}
	})
}

func botsideOpenGroup(app *state.App, m *Model, id string) {
	m.NewForm.Set(false)
	m.Selected.Set("")
	app.Page.Set("bots")
	m.OpenGroup(id)
}

func botsideAddBot(app *state.App, m *Model) {
	st := botside(m)
	known := map[string]bool{}
	for _, t := range botsideGroupable(m) {
		known[t.ID] = true
	}
	st.pendingBot = &botsidePending{known: known, until: time.Now().Add(10 * time.Minute)}
	st.group.dirty = true
	st.group.open.Set(false)
	openNewBot(app, m, "")
}

func botsideWatchNewBot(app *state.App, m *Model) {
	ui.Watch(func() int { return len(m.Payload.Get().Tasks) }, func(_, _ int) {
		st := botside(m)
		pending := st.pendingBot
		if pending == nil || st.group.edit != nil {
			return
		}
		if time.Now().After(pending.until) {
			st.pendingBot = nil
			return
		}
		for _, t := range botsideGroupable(m) {
			if pending.known[t.ID] {
				continue
			}
			st.pendingBot = nil
			if len(st.group.picks) < botsideLimit {
				st.group.picks = append(st.group.picks, t.ID)
			}
			st.group.bump()
			st.group.open.Set(true)
			return
		}
	})
}

func botsideGroupDialog(app *state.App, m *Model) {
	f := &botside(m).group
	sz := kit.Type(app)
	title := func() string {
		_ = f.rev.Get()
		if f.edit != nil {
			return i18n.T("bots.editGroup")
		}
		return i18n.T("bots.newGroup")
	}
	ui.Dialog(f.open, func(panel ui.Element) {
		panel.Label(title).Style(kit.Panel(app, 440), s.Gap(12), s.MaxHeight(s.Percent(85)))
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
			botsideText(app, title, sz.Display, botsideInk, s.FontWeight(s.Semibold), s.Grow(1), s.MinWidth(0))
			kit.CloseButton(app, "botside-group-close", func() { f.open.Set(false) })
		})
		ui.TextInput(f.name).MaxLength(100).
			Placeholder(func() string {
				_ = f.rev.Get()
				_ = m.Payload.Get()
				if text := botsideFormRead(m, f).suggested(); text != "" {
					return text
				}
				return i18n.T("bots.groupName")
			}).
			OnSubmit(func() { botsideSave(app, m) }).
			Key("botside-group-name").Label(btf("bots.groupName")).AutoFocus().
			OnChange(func() { f.dirty = true }).
			Style(inputStyle(app), s.Width(s.Fill), s.FontSize(sz.Body))
		ui.Dynamic(func() {
			_ = f.rev.Get()
			_ = m.Payload.Get()
			_ = m.LookRev.Get()
			botsideMembersPick(app, m, f)
		})
		ui.Dynamic(func() {
			if msg := f.err.Get(); msg != "" {
				botsideText(app, kit.Fixed(msg), sz.Meta, botsideError, s.Wrap(true))
			}
		})
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.End), s.Gap(8), s.NoShrink(true)).Children(func() {
			kit.Button(app, kit.ButtonProps{Key: "botside-group-cancel", Label: btf("botside.cancel"), OnClick: func() {
				f.dirty = false
				f.open.Set(false)
			}})
			label := func() string {
				_ = f.rev.Get()
				if f.edit != nil {
					return i18n.T("botside.save")
				}
				return i18n.T("botside.startGroup")
			}
			kit.Button(app, kit.ButtonProps{Key: "botside-group-save", Label: label, Tone: kit.Primary,
				Disabled: func() bool {
					_ = f.rev.Get()
					_ = m.Payload.Get()
					return f.busy.Get() || !botsideFormRead(m, f).ready()
				},
				OnClick: func() { botsideSave(app, m) }})
		})
	})
}

func botsideMembersPick(app *state.App, m *Model, f *botsideGroupForm) {
	sz := kit.Type(app)
	v := botsideFormRead(m, f)
	note := func(key string) { botsideText(app, btf(key), sz.Body, botsideMuted, s.Wrap(true)) }
	lonely := f.edit == nil && len(v.bots)+v.arriving < 2
	if lonely {
		ui.Column().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Start)).Children(func() {
			note("bots.needAnother")
			botsideAddButton(app, m, "botside-need-add", btf("bots.fresh"), kit.Primary)
		})
	} else {
		note("bots.ownerNote")
		note("botside.pickMembers")
	}
	ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(300), s.MinHeight(0), s.Shrink(1)).Children(func() {
		ui.Column().Style(s.Width(s.Fill)).Children(func() {
			for _, bot := range v.bots {
				task := bot
				on := slices.Contains(f.picks, task.ID)
				botsideCheckRow(app, botsidePick{
					key: "botside-pick:" + task.ID, name: task.Name(), checked: on,
					disabled: f.busy.Peek() || !on && len(v.selected) >= botsideLimit,
					toggle:   func() { botsideToggle(f, task.ID) },
					icon:     func() { botsideFace(app, m, task.ID, task.Repo, 32, botsideResting(m, task.ID)) },
				})
			}
			for _, mem := range v.gone {
				member := mem
				botsideCheckRow(app, botsidePick{
					key: "botside-pick:" + member.TaskID, name: member.Name, checked: true, disabled: f.busy.Peek(),
					toggle: func() { botsideToggle(f, member.TaskID) },
					icon:   func() { botsideFace(app, m, member.TaskID, member.ID, 32, avatar.Idle) },
					right: func() {
						botsideText(app, btf("botside.memberUnavailable"), sz.Meta, botsideWarning)
					},
				})
			}
		})
	})
	if v.arriving > 0 {
		botsideText(app, btf("botside.botArriving"), sz.Meta, botsideSubtle)
	}
	if f.edit == nil && !lonely {
		ui.Row().Style(s.Width(s.Fill)).Children(func() {
			kit.Link(app, "botside-add-new", btf("botside.addNewBot"), func() { botsideAddBot(app, m) })
		})
	}
	if f.edit != nil && slices.ContainsFunc(v.selected, func(t Task) bool {
		return !slices.ContainsFunc(f.edit.Members, func(g GroupMember) bool { return g.TaskID == t.ID })
	}) {
		note("botside.newMembersSee")
	}
	if len(v.gone) > 0 {
		botsideText(app, btf("botside.missingMembers"), sz.Body, botsideWarning, s.Wrap(true))
	}
}

func botsideAddButton(app *state.App, m *Model, key string, label func() string, tone kit.Tone) {
	kit.Button(app, kit.ButtonProps{Key: key, Label: label, Tone: tone, OnClick: func() { botsideAddBot(app, m) }})
}
