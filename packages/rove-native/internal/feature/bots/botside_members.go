package bots

import (
	"slices"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

var botsideFaults = map[string]string{
	"auth": "botside.memberAuth", "timeout": "botside.memberTimedOut", "declined": "botside.memberDeclined",
	"answer": "botside.memberUnclear", "engine": "botside.memberEngineError", "quota": "botside.memberQuota",
}

func botsideBroken(turn *GroupTurn) map[string]string {
	out := map[string]string{}
	if turn == nil {
		return out
	}
	for _, r := range turn.Replies {
		if r.State == "failed" && r.Stage == "judge" {
			fault := r.Fault
			if botsideFaults[fault] == "" {
				fault = "engine"
			}
			out[r.Member.TaskID] = fault
		} else {
			delete(out, r.Member.TaskID)
		}
	}
	return out
}

func botsideTyping(th GroupThread) map[string]bool {
	out := map[string]bool{}
	for _, r := range th.Runs {
		if r.Typing {
			out[r.Member.TaskID] = true
		}
	}
	if groupBusy(th.Turn) {
		for _, r := range th.Turn.Replies {
			if r.State == "pending" && (r.Typing || r.Stage == "reply") {
				out[r.Member.TaskID] = true
			}
		}
	}
	return out
}

func botsideStop(app *state.App, m *Model, id string, seq int, mem GroupMember) {
	args := map[string]any{"id": id, "seq": seq, "member": mem.TaskID}
	kit.Go(app, botsideTimeout, "bots.groupStop", args, func(_ struct{}, err error) {
		if err != nil {
			botsideToast(m, "error", btPeek("botside.stopError"))
		} else {
			botsideToast(m, "", btPeek("botside.memberStopped", "name", mem.Name))
		}
		m.loadGroup(id, false)
	})
}

func botsideMention(m *Model, id, handle string) {
	sig := m.draft(groupDraftKey(id))
	text := sig.Peek()
	if _, at := mentionToken(text); at >= 0 {
		text = text[:at]
	}
	if text != "" && !strings.HasSuffix(text, " ") && !strings.HasSuffix(text, "\n") {
		text += " "
	}
	sig.Set(text + "@" + handle + " ")
}

func botsideMembers(app *state.App, m *Model, id string) {
	sz := kit.Type(app)
	ui.Column().Style(s.Width(s.Fill)).Children(func() {
		ui.Dynamic(func() {
			th := m.Thread.Get()
			roles := m.GroupInfo.Get()
			_ = m.Payload.Get()
			_ = m.LookRev.Get()
			if th.Group.ID != id {
				ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center), s.Padding(16)).Children(func() { ui.Spinner() })
				return
			}
			typing := botsideTyping(th)
			broken := botsideBroken(th.Turn)
			botsideSection(func() {
				botsideHead(app, btf("botside.sideMembers"), kit.Fixed(itoa(len(th.Group.Members)+1)), nil)
				botsideOwnerRow(app, m)
				for _, mem := range th.Group.Members {
					member := mem
					task, known := botsideTask(m, member.TaskID)
					now := typing[member.TaskID]
					var run *GroupRun
					for i := range th.Runs {
						if th.Runs[i].Member.TaskID == member.TaskID && th.Runs[i].Working {
							run = &th.Runs[i]
						}
					}
					status, color := "", botsideError
					switch {
					case now:
						status, color = "bots.memberTyping", botsideAccent
					case run != nil:
						status, color = "botside.memberWorking", botsideSuccess
					case !known:
						status = "botside.memberUnavailable"
					case broken[member.TaskID] != "":
						status = botsideFaults[broken[member.TaskID]]
					}
					pose := avatar.Idle
					if now || run != nil {
						pose = avatar.Working
					} else if known {
						pose = botPose(task, m.asksOf(task))
					}
					label := member.Name
					if member.Name != member.Handle {
						label += " (@" + member.Handle + ")"
					}
					hovered := ui.NewSignal(false)
					focused := ui.NewSignal(false)
					ui.Row().Style(
						s.Width(s.Fill), s.MinHeight(44), s.Gap(4), s.Align(s.Center), s.Radius(8), s.Padding(0, 4, 0, 0),
						s.Background(func() s.Color {
							if hovered.Get() {
								return app.Palette.Get().Hover.Alpha(0.5)
							}
							return s.Transparent
						}),
					).OnHover(hovered.Set).Children(func() {
						mention := func() { botsideMention(m, id, member.Handle) }
						ui.Row().Style(s.Grow(1), s.MinWidth(0), s.Gap(8), s.Align(s.Center), s.Padding(8), s.Cursor(s.CursorPointer)).
							Key("botside-mention:" + member.Handle).Role(ui.RoleButton).
							Label(bt("botside.memberMention", "name", member.Name)).Tooltip(bt("botside.memberMention", "name", member.Name)).
							Focusable().OnClick(mention).OnKey(func(ev ui.KeyEvent) bool {
							if ev.Mods != 0 || ev.Key != ui.KeyEnter && ev.Key != ui.KeySpace {
								return false
							}
							mention()
							return true
						}).Children(func() {
							botsideFace(app, m, member.TaskID, member.ID, 32, pose)
							ui.Column().Style(s.Grow(1), s.MinWidth(0)).Children(func() {
								ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
									botsideText(app, kit.Fixed(label), sz.Body, botsideTone(th.Group.Members, member.TaskID), s.FontWeight(s.Medium), s.SingleLine(true), s.MinWidth(0))
									if status != "" {
										ui.Row().Style(s.Gap(4), s.Align(s.Center), s.NoShrink(true)).Children(func() {
											if run != nil && !now {
												ui.Box().Style(s.Width(6), s.Height(6), s.Radius(3), s.Background(func() s.Color { return app.Palette.Get().Success }))
											}
											botsideText(app, btf(status), sz.Meta, color)
										})
									}
								})
								if role := roles[member.TaskID]; role != "" {
									botsideText(app, kit.Fixed(role), sz.Meta, botsideMuted, s.SingleLine(true))
								}
							})
						})
						switch {
						case slices.ContainsFunc(th.Runs, func(r GroupRun) bool { return r.Member.TaskID == member.TaskID }):
							kit.Link(app, "botside-process:"+member.Handle, btf("botside.memberProcess"), func() { m.SideTab.Set("process:" + member.TaskID) })
						case now && th.Turn != nil:
							kit.Link(app, "botside-stop:"+member.Handle, btf("botside.stopReplies"), func() {
								botsideStop(app, m, id, th.Turn.Seq, member)
							}).Label(bt("botside.stopOne", "name", member.Name))
						case known:
							ui.Box().Style(s.NoShrink(true), s.Opacity(func() float32 {
								if hovered.Get() || focused.Get() {
									return 1
								}
								return 0
							})).Children(func() {
								kit.IconButton(app, kit.IconButtonProps{Key: "botside-chat:" + member.Handle, Icon: "message",
									Label:   func() string { return bt("botside.memberChat", "name", member.Name) },
									OnClick: func() { app.Select(member.TaskID); app.Page.Set("") },
								}).OnFocus(focused.Set)
							})
						}
					})
				}
			})
		})
	})
}

func botsideOwnerRow(app *state.App, m *Model) {
	sz := kit.Type(app)
	v := &botside(m).owner
	ui.Row().Style(s.Width(s.Fill), s.MinHeight(44), s.Gap(8), s.Align(s.Center), s.Padding(4, 4, 4, 8)).Children(func() {
		ui.Box().Style(s.Width(32), s.Height(32), s.NoShrink(true)).Children(func() {
			ui.Dynamic(func() {
				avatar.View(botsideOwnerProps(v.look.Get(), 32, app.Palette.Get().Paper))
			})
		})
		botsideText(app, func() string { return i18n.T("bots.you") }, sz.Body, botsideInk, s.FontWeight(s.Medium), s.Grow(1), s.MinWidth(0), s.SingleLine(true))
		botsideText(app, btf("botside.owner"), sz.Meta, botsideSubtle)
		kit.IconButton(app, kit.IconButtonProps{Key: "botside-owner-face", Icon: "pencil", Label: btf("botside.ownerFace"), OnClick: func() { v.open.Set(true) }})
	})
}
