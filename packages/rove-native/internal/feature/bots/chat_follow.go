package bots

import (
	"context"
	"slices"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type chatIssue struct {
	ID     int    `json:"id"`
	Title  string `json:"title"`
	Status string `json:"status"`
	TaskID string `json:"taskId"`
}

type chatFollowUp struct {
	group, name string
	row         HandoffRow
	sent        []HandoffRow
	cards       *ui.Signal[[]chatIssue]
	loaded      *ui.Signal[bool]
	err         *ui.Signal[string]
}

func (v *chatScreen) openSent(id string) {
	m := v.m
	rows := m.Board.Peek().Sent
	i := slices.IndexFunc(rows, func(h HandoffRow) bool { return h.ID == id })
	if i < 0 {
		return
	}
	c := chatOf(m)
	c.follow = &chatFollowUp{
		group: v.id, name: m.Thread.Peek().Group.Name, row: rows[i], sent: slices.Clone(rows),
		cards: ui.NewSignalFunc([]chatIssue(nil), nil), loaded: ui.NewSignal(false), err: ui.NewSignal(""),
	}
	c.upOpen.Set(true)
	chatFollowLoad(m, c.follow)
}

func chatFollowLoad(m *Model, f *chatFollowUp) {
	if f.row.To.Kind != "issue" || !m.app.Mods.Peek()["kanban"] {
		return
	}
	f.err.Set("")
	repo := f.row.To.Repo
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Issues []chatIssue `json:"issues"`
		}
		err := m.do(ctx, "issue.list", map[string]any{"repo": repo}, &reply)
		m.post(func() {
			if err != nil {
				f.err.Set(kit.ErrorText(err))
				return
			}
			f.cards.Set(reply.Issues)
			f.loaded.Set(true)
		})
	}()
}

type chatNow struct {
	gone, state, title string
	ready              bool
}

func chatSessionNow(p Payload, id string) chatNow {
	all := append(slices.Clone(p.Tasks), p.Archived...)
	i := slices.IndexFunc(all, func(t Task) bool { return t.ID == id })
	if i < 0 {
		return chatNow{gone: i18n.T("botchat.followNoSession"), ready: true}
	}
	t := all[i]
	if t.Archived || i >= len(p.Tasks) {
		return chatNow{state: i18n.T("botchat.followArchived"), title: t.Title, ready: true}
	}
	key := map[string]string{
		"waiting-on-you": "botchat.stateWaiting", "landing": "botchat.stateLanding",
		"ready-for-review": "botchat.stateReview", "working": "botchat.stateWorking", "idle": "botchat.followIdle",
	}[t.Group]
	if key == "" {
		key = "botchat.followUnknown"
	}
	return chatNow{state: i18n.T(key), title: t.Title, ready: true}
}

func (f *chatFollowUp) now(m *Model) chatNow {
	p, to := m.Payload.Get(), f.row.To
	if to.Kind == "session" {
		return chatSessionNow(p, to.Task)
	}
	if !m.app.Mods.Get()["kanban"] {
		return chatNow{gone: i18n.T("botchat.handNoKanban"), ready: true}
	}
	cards, loaded := f.cards.Get(), f.loaded.Get()
	if !loaded {
		return chatNow{}
	}
	i := slices.IndexFunc(cards, func(c chatIssue) bool { return c.ID == to.Issue })
	if i < 0 {
		return chatNow{gone: chatFill(i18n.T("botchat.followNoCard"), "issue", itoa(to.Issue)), ready: true}
	}
	card := cards[i]
	lane := card.Status
	if key := map[string]string{"backlog": "botchat.laneBacklog", "in_progress": "botchat.laneInProgress", "parked": "botchat.laneParked", "done": "botchat.laneDone"}[card.Status]; key != "" {
		lane = i18n.T(key)
	}
	if card.TaskID != "" {
		if worker := chatSessionNow(p, card.TaskID); worker.state != "" {
			lane = chatFill(i18n.T("botchat.followLinked"), "lane", lane, "state", worker.state)
		}
	}
	return chatNow{state: lane, title: card.Title, ready: true}
}

func (f *chatFollowUp) where(p Payload) string {
	to := f.row.To
	if to.Kind == "issue" {
		return to.Repo + " #" + itoa(to.Issue)
	}
	repos := chatAllRepos(nil, p)
	place, branch := "", ""
	for _, t := range p.Tasks {
		if t.ID == to.Task {
			place, branch = chatPlace(t, repos), t.Branch
		}
	}
	return chatJoinDot(to.Name, place, branch, "…"+chatTail(to.Task, 6))
}

func (f *chatFollowUp) open(app *state.App, m *Model) {
	to, group, name, h := f.row.To, f.group, f.name, f.row
	chatOf(m).upOpen.Set(false)
	names, repos := chatSentNames(m.Payload.Peek(), f.sent)
	where := chatWhere(to, repos, names)
	ctx := m.ctx
	if to.Kind == "issue" {
		app.Page.Set("kanban")
	} else {
		app.Select(to.Task)
	}
	kit.ToastAction(ctx, "", chatFill(i18n.Peek("botchat.followOpened"), "where", where), chatFill(i18n.Peek("botchat.followBack"), "name", name), func() {
		app.Page.Set("bots")
		m.OpenGroup(group)
		if h.Item != "" {
			openSide(m, "board")
		} else {
			botsideReveal(app, m, group, h.From, "")
		}
	})
}

func chatFact(app *state.App, term string, value string) {
	ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Start)).Children(func() {
		chatText(app, kit.Type(app).Meta, chatMute(app), chatT(term), s.Width(72), s.NoShrink(true), s.Wrap(true))
		chatText(app, kit.Type(app).Body, chatInk(app), kit.Fixed(value), s.Grow(1), s.MinWidth(0), s.Wrap(true))
	})
}

func chatFollowDialog(app *state.App, m *Model) {
	c := chatOf(m)
	kit.Dialog(c.upOpen, func(panel ui.Element) {
		f := c.follow
		if f == nil {
			return
		}
		panel.Label(chatT("botchat.followTitle")).Style(kit.Panel(app, 420), s.Gap(12), s.MaxHeight(s.Percent(85)))
		chatText(app, kit.Type(app).Title, chatInk(app), chatT("botchat.followTitle"), s.FontWeight(s.Semibold))
		ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
			ui.Dynamic(func() {
				p := m.Payload.Get()
				now := f.now(m)
				chatFact(app, "botchat.followTo", f.where(p))
				chatFact(app, "botchat.followAt", chatDayLine(f.row.At, i18n.Current())+" "+chatClock(f.row.At))
				if now.state != "" {
					chatFact(app, "botchat.followNow", now.state)
				}
				original := f.row.To.Name
				if f.row.To.Kind == "issue" {
					original = f.row.To.Title
				}
				if now.title != "" && now.title != original {
					chatFact(app, "botchat.followNamed", now.title)
				}
				if failed := f.err.Get(); failed != "" && !now.ready {
					chatErrorLine(app, kit.Fixed(failed))
					kit.Link(app, "chat-follow-retry", chatT("botchat.retry"), func() { chatFollowLoad(m, f) })
				} else if !now.ready {
					ui.Box().Style(s.Width(s.Percent(60)), s.Height(12), s.Radius(4), s.Background(func() s.Color { return app.Palette.Get().Inset }))
				}
				if now.gone != "" {
					chatErrorLine(app, kit.Fixed(now.gone))
				}
			})
		})
		chatHint(app, chatT("botchat.followNote"))
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.End), s.Gap(8)).Children(func() {
			kit.Button(app, kit.ButtonProps{Key: "chat-follow-close", Label: chatT("botchat.followClose"), OnClick: func() { c.upOpen.Set(false) }})
			label := "botchat.followOpenSession"
			if f.row.To.Kind == "issue" {
				label = "botchat.followOpenCard"
			}
			kit.Button(app, kit.ButtonProps{Key: "chat-follow-open", Label: chatT(label), Tone: kit.Primary,
				Disabled: func() bool { now := f.now(m); return !now.ready || now.gone != "" },
				OnClick:  func() { f.open(app, m) }})
		})
	})
}
