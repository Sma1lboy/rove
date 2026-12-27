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
	"rove-native/internal/theme"
)

func (f *listNewForm) restores(p Payload) bool {
	return f.start.id == "rove" && listHasRove(listBots(p, true))
}

func (f *listNewForm) taken(p Payload) bool {
	called := strings.TrimSpace(f.name.Get())
	return f.start.id != "rove" && slices.ContainsFunc(listTaken(p), func(n string) bool { return strings.EqualFold(n, called) })
}

func (f *listNewForm) ready(p Payload) bool {
	return f.start.id == "rove" || strings.TrimSpace(f.name.Get()) != "" && !f.taken(p)
}

func listForm(app *state.App, m *Model, l *listState) {
	f := &l.form
	sz := kit.Type(app)
	rove := f.start.id == "rove"
	restores := func() bool { return f.restores(m.Payload.Get()) }
	blocked := func() bool { return f.busy.Get() || !f.ready(m.Payload.Get()) }
	send := func() { listCreate(app, m, l) }

	back := ui.Row().Key("botlist-back").Style(s.AlignSelf(s.Start), s.Gap(6), s.Align(s.Center), s.PaddingY(3), s.PaddingX(5), s.NoShrink(true), listHover(app, 8, nil))
	listPress(back, func() { f.store(); f.step.Set("") }).Label(listT("setupBack")).Children(func() {
		listIcon(app, "chevron-left", 12)
		listStr(app, listT("setupBack"), sz.Meta, listMuted)
	})
	listDialogBody(func() {
		if rove {
			ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Center)).Children(func() {
				listAvatar(app, "rove", avatar.Look{}, 56, app.Palette.Get().Sidebar, true)
				ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
					listStr(app, "Rove", sz.Title, listInk, s.FontWeight(s.Medium))
					listStr(app, listT("roveHint"), sz.Meta, listSubtle, s.Wrap(true))
				})
			})
		} else {
			listIdentity(app, m, l, send)
		}
		listDefaultsGroup(app, m, f, restores)
		listError(app, func() string {
			if f.taken(m.Payload.Get()) {
				return listT("nameTaken", "name", strings.TrimSpace(f.name.Get()))
			}
			return f.err.Get()
		})
	})
	listActions(func() {
		listButton(app, "botlist-form-cancel", func() string { return listT("dialogCancel") }, kit.Neutral, true, nil, func() { listDiscardNew(app, m, l) })
		label := func() string {
			if rove {
				return listT("use")
			}
			return i18n.T("bots.create")
		}
		listButton(app, "botlist-create", label, kit.Primary, true, blocked, send)
	})
}

func listIdentity(app *state.App, m *Model, l *listState, send func()) {
	f := &l.form
	sz := kit.Type(app)
	ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Center), s.NoShrink(true)).Children(func() {
		ui.Box().Style(s.Width(56), s.Height(56), s.NoShrink(true)).Children(func() {
			ui.Dynamic(func() {
				listAvatar(app, strings.TrimSpace(f.name.Peek()), f.look.Get(), 56, app.Palette.Get().Sidebar, true)
			})
		})
		input := ui.TextInput(f.name).MaxLength(80).Placeholder(func() string { return i18n.T("bots.name") }).OnSubmit(send)
		if f.start.id == "own" && f.start.mine == nil {
			input.AutoFocus()
		}
		input.Key("botlist-name").Label(func() string { return i18n.T("bots.name") }).Style(listInput(app), s.Grow(1), s.Width(0), s.MinWidth(0))
		kit.Link(app, "botlist-face", func() string { return i18n.T("bots.faceEdit") }, func() { f.lookOpen.Set(!f.lookOpen.Peek()) })
	})
	ui.Show(f.lookOpen.Get, func() {
		ui.Column().Style(s.Width(s.Fill), s.MaxHeight(208), s.NoShrink(true)).Children(func() {
			ui.Dynamic(func() {
				avatar.LookPicker(app.Palette.Get(), strings.TrimSpace(f.name.Peek()), f.look.Get(), f.look.Set, sz)
			})
		})
	})
	ui.TextArea(f.purpose).MaxLength(2000).Lines(2, 6).Placeholder(func() string { return i18n.T("bots.purposeHint") }).
		Key("botlist-purpose").Label(func() string { return i18n.T("bots.purpose") }).Style(listArea(app), s.MinHeight(56))
	ui.Dynamic(func() { listKeep(app, m, l, sz) })
}

func listKeep(app *state.App, m *Model, l *listState, sz theme.TypeScale) {
	f := &l.form
	given := f.given.Get()
	roles := l.roles.Get()
	called := strings.TrimSpace(f.name.Get())
	purpose := strings.TrimSpace(f.purpose.Get())
	edited := !l.rolesFailed.Get() && called != "" && purpose != "" && purpose != strings.TrimSpace(given)
	mine := f.start.mine
	if mine != nil {
		listStr(app, listT("roleCopies", "name", mine.Name), sz.Meta, listMuted, s.Wrap(true))
	}
	if !edited {
		return
	}
	if mine == nil && slices.ContainsFunc(roles, func(r listRole) bool { return strings.EqualFold(r.Name, called) }) {
		return
	}
	label, id, name := listPeek("roleKeep"), "", called
	if mine != nil {
		label, id, name = listPeek("roleUpdate", "name", mine.Name), mine.ID, mine.Name
	}
	ui.Row().Style(s.Width(s.Fill), s.Justify(s.End)).Children(func() {
		kit.Link(app, "botlist-keep", kit.Fixed(label), func() {
			listKeepRole(app, m, id, name, f.purpose.Peek(), func(role listRole, err error) {
				if err != nil {
					kit.Toast(m.ctx, "error", kit.ErrorText(err))
					return
				}
				f.start.mine = &role
				f.purpose.Set(role.Purpose)
				f.given.Set(role.Purpose)
			})
		})
	})
}

func listDefaultsGroup(app *state.App, m *Model, f *listNewForm, restores func() bool) {
	sz := kit.Type(app)
	line := func() s.Color { return app.Palette.Get().Line }
	ui.Column().Style(s.Width(s.Fill), s.NoShrink(true), s.Radius(12), s.BorderWidth(1), s.BorderColor(line), s.Background(func() s.Color { return app.Palette.Get().Surface })).Children(func() {
		ui.Dynamic(func() {
			kept := restores()
			count := 0
			row := func(label, hint string, color func(theme.Palette) s.Color, control func()) {
				if count > 0 {
					ui.Box().Style(s.Height(1), s.MarginX(16), s.Background(line))
				}
				count++
				ui.Row().Key("botlist-default-"+label).Style(s.Width(s.Fill), s.MinHeight(48), s.PaddingX(16), s.PaddingY(10), s.Gap(12), s.Align(s.Center)).Children(func() {
					ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
						listStr(app, label, sz.Body, listInk, s.Wrap(true))
						if hint != "" {
							listStr(app, hint, sz.Meta, color, s.Wrap(true))
						}
					})
					if control != nil {
						control()
					}
				})
			}
			if _, _, ok := f.engines.current(m); ok && !kept {
				row(i18n.T("bots.engine"), "", listMuted, func() { listEngineButton(app, m, &f.engines) })
			}
			toggle := func(label, onHint, offHint string, sig *ui.Signal[bool]) {
				hint := offHint
				if sig.Get() {
					hint = onHint
				}
				row(label, hint, listMuted, func() { ui.Switch(sig, "").Key("botlist-switch-" + label).Label(label) })
			}
			if kept {
				row(listT("setupKept"), listT("setupKeptHint"), listMuted, nil)
			} else {
				toggle(i18n.T("bots.checkins"), i18n.T("bots.setupCheckins"), listT("setupQuiet"), f.checkins)
				toggle(i18n.T("bots.asksFirst"), i18n.T("bots.setupAsks"), listT("setupActs"), f.asks)
			}
			account := f.github.Get()
			missing := f.start.id == "prs" && account != nil && *account == ""
			hint, color := listT("setupChat"), listMuted
			if missing {
				hint, color = listT("setupNoPrs"), func(p theme.Palette) s.Color { return p.Warning }
			}
			row(listT("setupConnectors"), hint, color, func() {
				if account == nil {
					return
				}
				value := listPeek("setupNoGithub")
				if *account != "" {
					value = "GitHub · " + *account
				}
				listStr(app, value, sz.Meta, listMuted, s.Font("monospace"), s.SingleLine(true), s.Shrink(1))
			})
		})
	})
}

func listDiscardNew(app *state.App, m *Model, l *listState) {
	f := &l.form
	slot, start := f.slot(), f.start
	draft := f.current()
	dirty := listTouched(draft, f.shipped[slot])
	delete(f.drafts, slot)
	f.step.Set("")
	f.open.Set(false)
	if !dirty {
		return
	}
	kit.ToastAction(m.ctx, "", listPeek("unsavedDropped"), listPeek("unsavedRestore"), func() {
		if _, again := f.drafts[slot]; !again {
			f.drafts[slot] = draft
		}
		openNewBotStart(app, m, start)
	})
}

func listCreate(app *state.App, m *Model, l *listState) {
	f := &l.form
	p := m.Payload.Peek()
	if f.busy.Peek() || !f.ready(p) || !m.claim("botlist-create") {
		return
	}
	kept := f.restores(p)
	draft := f.current()
	start, slot := f.start, f.slot()
	checkins := kept || draft.Checkins
	asking := draft.Asks && !kept
	args := listRequest(start, draft, checkins)
	if !kept {
		f.engines.args(m, args)
	}
	op := "bots.create"
	if asking {
		op = "bots.createAsking"
	}
	f.busy.Set(true)
	f.err.Set("")
	kit.Go(app, 90*time.Second, op, args, func(reply struct {
		TaskID   string `json:"taskId"`
		Checkins *bool  `json:"checkins"`
		Mode     string `json:"mode"`
	}, err error) {
		m.release("botlist-create")
		f.busy.Set(false)
		if err != nil {
			switch {
			case asking && kit.ErrorCode(err) == "UNKNOWN_OP":
				f.err.Set(listPeek("asksTooOld"))
			case kit.Uncertain(err):
				f.err.Set(listPeek("createUnsure"))
			default:
				f.err.Set(kit.ErrorText(err))
			}
			if !f.open.Peek() {
				kit.Toast(m.ctx, "error", f.err.Peek())
			}
			return
		}
		if asking && reply.Mode != "default" {
			kit.Toast(m.ctx, "error", listPeek("asksUnsure"))
		}
		if !kept && reply.Checkins != nil && *reply.Checkins != checkins {
			kit.Toast(m.ctx, "", listPeek("checkinsUnsure"))
		}
		delete(f.drafts, slot)
		f.step.Set("")
		f.open.Set(false)
		listFor(m).browsing.Set(false)
		go m.fetchLooks(Payload{Tasks: []Task{{ID: reply.TaskID, Connector: "bot"}}})
		app.Page.Set("")
		app.RightPanel.Set("bot")
		app.Select(reply.TaskID)
	})
}
