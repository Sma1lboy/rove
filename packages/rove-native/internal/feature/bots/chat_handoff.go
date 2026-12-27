package bots

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const chatTitleLimit = 120

type chatHandForm struct {
	id      string
	source  HandoffSource
	members []GroupMember

	kind, repo, task, title, preview, previewErr, err *ui.Signal[string]
	repos                                             *ui.Signal[[]string]
	listed, busy                                      *ui.Signal[bool]
	run                                               *ui.Signal[int]
	seq                                               int
}

func chatHandOff(m *Model, source HandoffSource) {
	c := chatOf(m)
	th := m.Thread.Peek()
	kind := "session"
	if m.app != nil && m.app.Mods.Peek()["kanban"] {
		kind = "issue"
	}
	line, _, _ := strings.Cut(source.Text, "\n")
	c.hand = chatHandForm{
		id: m.GroupID.Peek(), source: source, members: th.Group.Members,
		kind: ui.NewSignal(kind), repo: ui.NewSignal(""), task: ui.NewSignal(""),
		title:   ui.NewSignal(truncateRunes(strings.Join(strings.Fields(line), " "), chatTitleLimit)),
		preview: ui.NewSignal(""), previewErr: ui.NewSignal(""), err: ui.NewSignal(""),
		repos: ui.NewSignalFunc([]string(nil), nil), listed: ui.NewSignal(false), busy: ui.NewSignal(false), run: ui.NewSignal(0),
	}
	c.handOpen.Set(true)
	f := c.hand
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Repos []string `json:"repos"`
		}
		err := m.do(ctx, "repos.list", map[string]any{}, &reply)
		m.post(func() {
			if err == nil {
				f.repos.Set(reply.Repos)
			}
			f.listed.Set(true)
		})
	}()
}

func chatAllRepos(saved []string, p Payload) []string {
	out := slices.Clone(saved)
	for _, t := range p.Tasks {
		if t.Repo != "" && t.Connector != "bot" && !t.Archived && !t.NoProject && !slices.Contains(out, t.Repo) {
			out = append(out, t.Repo)
		}
	}
	return out
}

func chatRepoLabel(repo string, all []string) string {
	parts := strings.Split(strings.TrimRight(repo, "/"), "/")
	base := parts[len(parts)-1]
	for _, other := range all {
		if other != repo && strings.HasSuffix(strings.TrimRight(other, "/"), "/"+base) && len(parts) > 1 {
			return parts[len(parts)-2] + "/" + base
		}
	}
	return base
}

func chatPlace(t Task, repos []string) string {
	if t.Connector == "bot" {
		return ""
	}
	return chatRepoLabel(t.Repo, repos)
}

func chatJoinDot(parts ...string) string {
	return strings.Join(slices.DeleteFunc(parts, func(p string) bool { return p == "" }), " · ")
}

func chatTail(id string, n int) string {
	if len(id) > n {
		return id[len(id)-n:]
	}
	return id
}

func chatSessionNames(tasks []Task, repos []string) map[string]string {
	titles, branched := map[string]int{}, map[string]int{}
	long := func(t Task) string { return chatJoinDot(t.Title, chatPlace(t, repos), t.Branch) }
	for _, t := range tasks {
		titles[t.Title]++
		branched[long(t)]++
	}
	out := make(map[string]string, len(tasks))
	for _, t := range tasks {
		switch {
		case titles[t.Title] < 2:
			out[t.ID] = t.Title
		case branched[long(t)] < 2:
			out[t.ID] = long(t)
		default:
			out[t.ID] = long(t) + " · …" + chatTail(t.ID, 4)
		}
	}
	return out
}

func chatLiveTasks(p Payload) []Task {
	return slices.DeleteFunc(slices.Clone(p.Tasks), func(t Task) bool { return t.Archived || t.Deleting })
}

func chatWhere(to HandoffTarget, repos []string, names map[string]string) string {
	if to.Kind == "issue" {
		return chatFill(i18n.T("botchat.handCard"), "repo", chatRepoLabel(to.Repo, repos), "issue", itoa(to.Issue))
	}
	if name := names[to.Task]; name != "" {
		return name
	}
	return to.Name
}

func chatSentNames(p Payload, rows []HandoffRow) (map[string]string, []string) {
	var repos []string
	for _, h := range rows {
		if h.To.Kind == "issue" {
			repos = append(repos, h.To.Repo)
		}
	}
	live := chatLiveTasks(p)
	names := chatSessionNames(live, repos)
	for _, h := range rows {
		to := h.To
		if to.Kind != "session" || names[to.Task] != "" {
			continue
		}
		twin := slices.ContainsFunc(p.Tasks, func(t Task) bool { return t.Title == to.Name }) ||
			slices.ContainsFunc(rows, func(o HandoffRow) bool { return o.To.Kind == "session" && o.To.Task != to.Task && o.To.Name == to.Name })
		names[to.Task] = to.Name
		if twin {
			names[to.Task] += " · …" + chatTail(to.Task, 4)
		}
	}
	return names, repos
}

func chatSentLabels(m *Model) []chatSent {
	rows := m.Board.Get().Sent
	names, repos := chatSentNames(m.Payload.Get(), rows)
	out := make([]chatSent, len(rows))
	for i, h := range rows {
		out[i] = chatSent{ID: h.ID, Label: chatWhere(h.To, repos, names), Repo: h.To.Repo, Kind: h.To.Kind, At: h.At}
	}
	return out
}

func (f chatHandForm) args(target string) map[string]any {
	args := map[string]any{"id": f.id, "to": f.kind.Peek()}
	if f.source.Item != "" {
		args["item"] = f.source.Item
	} else {
		args["from"] = f.source.From
	}
	if f.kind.Peek() == "issue" {
		args["repo"] = target
	} else {
		args["task"] = target
	}
	return args
}

type chatHandPick struct {
	options []string
	names   map[string]string
	target  string
	gone    bool
	empty   string
	where   string
}

func (f chatHandForm) pick(m *Model) chatHandPick {
	p := m.Payload.Get()
	repos := chatAllRepos(f.repos.Get(), p)
	var out chatHandPick
	out.names = map[string]string{}
	chosen := f.task
	if f.kind.Get() == "issue" {
		chosen = f.repo
		out.options = repos
		for _, r := range repos {
			out.names[r] = chatRepoLabel(r, repos)
		}
		switch {
		case !m.app.Mods.Get()["kanban"]:
			out.empty = "botchat.handNoKanban"
		case f.listed.Get() && len(repos) == 0:
			out.empty = "botchat.handNoWorkspace"
		}
	} else {
		member := func(id string) bool {
			return slices.ContainsFunc(f.members, func(g GroupMember) bool { return g.TaskID == id })
		}
		sessions := slices.DeleteFunc(chatLiveTasks(p), func(t Task) bool { return t.Connector == "bot" && !member(t.ID) })
		slices.SortStableFunc(sessions, func(a, b Task) int {
			switch x, y := member(a.ID), member(b.ID); {
			case x == y:
				return 0
			case x:
				return -1
			}
			return 1
		})
		names := chatSessionNames(sessions, repos)
		for _, t := range sessions {
			out.options = append(out.options, t.ID)
			out.names[t.ID] = names[t.ID]
			if member(t.ID) {
				out.names[t.ID] = chatFill(i18n.T("botchat.handMember"), "name", names[t.ID])
			}
		}
		if len(sessions) == 0 {
			out.empty = "botchat.handNoSession"
		}
		for _, t := range sessions {
			if t.ID == chosen.Get() {
				out.where = chatJoinDot(t.Title, chatPlace(t, repos), t.Branch, "…"+chatTail(t.ID, 6))
			}
		}
	}
	value := chosen.Get()
	switch {
	case value == "":
		if len(out.options) > 0 && (f.kind.Get() == "session" || f.listed.Get()) {
			out.target = out.options[0]
		}
	case slices.Contains(out.options, value):
		out.target = value
	default:
		out.gone = true
	}
	if f.kind.Get() == "issue" {
		out.where = out.target
	} else if out.target != "" && out.where == "" {
		for _, t := range p.Tasks {
			if t.ID == out.target {
				out.where = chatJoinDot(t.Title, chatPlace(t, repos), t.Branch, "…"+chatTail(t.ID, 6))
			}
		}
	}
	return out
}

func chatHandPreview(m *Model, f *chatHandForm, target string) {
	f.seq++
	seq := f.seq
	f.preview.Set("")
	f.previewErr.Set("")
	if target == "" {
		return
	}
	args := f.args(target)
	args["dry"] = true
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Text string `json:"text"`
		}
		err := m.do(ctx, "bots.handOff", args, &reply)
		m.post(func() {
			if seq != f.seq {
				return
			}
			if err != nil {
				f.previewErr.Set(kit.ErrorText(err))
				return
			}
			f.preview.Set(reply.Text)
		})
	}()
}

func chatHandError(err error) (string, bool) {
	var api *bridge.APIError
	if errors.As(err, &api) {
		switch api.Code {
		case "CHANGED":
			return i18n.Peek("botchat.handChanged"), true
		case "NOT_FOUND":
			return i18n.Peek("botchat.handGone"), false
		}
	}
	return kit.ErrorText(err), false
}

func chatHandSend(m *Model, f *chatHandForm, target string) {
	text := f.preview.Peek()
	title := strings.TrimSpace(f.title.Peek())
	if f.busy.Peek() || target == "" || text == "" || f.kind.Peek() == "issue" && title == "" {
		return
	}
	args := f.args(target)
	args["seen"] = text
	if f.kind.Peek() == "issue" {
		args["title"] = title
	}
	f.busy.Set(true)
	f.err.Set("")
	c, id := chatOf(m), f.id
	open := c.handOpen
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		var reply struct {
			Handoff HandoffRow `json:"handoff"`
			Same    bool       `json:"same"`
		}
		err := m.do(ctx, "bots.handOff", args, &reply)
		m.post(func() {
			f.busy.Set(false)
			if err != nil {
				msg, changed := chatHandError(err)
				f.err.Set(msg)
				if changed {
					f.run.Set(f.run.Peek() + 1)
				}
				return
			}
			if c.hand.busy == f.busy {
				open.Set(false)
			}
			names, repos := chatSentNames(m.Payload.Peek(), []HandoffRow{reply.Handoff})
			key := "botchat.handDone"
			if reply.Same {
				key = "botchat.handSame"
			}
			m.chatToast("", chatFill(i18n.Peek(key), "where", chatWhere(reply.Handoff.To, repos, names)))
			m.loadBoard(id)
		})
	}()
}

func chatFieldLabel(app *state.App, key string) {
	chatText(app, kit.Type(app).Meta, chatMute(app), chatT(key), s.FontWeight(s.Medium))
}

func chatHandDialog(app *state.App, m *Model) {
	c := chatOf(m)
	kit.Dialog(c.handOpen, func(panel ui.Element) {
		form := c.hand
		f := &form
		panel.Label(chatT("botchat.handTitle")).Style(kit.Panel(app, 460), s.Gap(12), s.MaxHeight(s.Percent(85)))
		chatText(app, kit.Type(app).Title, chatInk(app), chatT("botchat.handTitle"), s.FontWeight(s.Semibold))
		var target, empty string
		ui.Watch(func() string {
			p := f.pick(m)
			return f.kind.Get() + "\x00" + p.target + "\x00" + p.empty + "\x00" + itoa(f.run.Get())
		}, func(_, _ string) {
			p := f.pick(m)
			target, empty = p.target, p.empty
			if empty != "" {
				target = ""
			}
			chatHandPreview(m, f, target)
		})
		ui.ScrollView().Style(s.Width(s.Fill), s.MinHeight(0), s.Shrink(1)).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.Gap(12)).Children(func() {
				ui.DynamicOn(func() string { return f.kind.Get() + fmt.Sprint(f.pick(m)) + i18n.Current() }, func(string) {
					kind := f.kind.Peek()
					kit.Segmented(app, "chat-hand-kind", kind, []kit.Pick{{Value: "issue", Label: chatT("botchat.handKanban")}, {Value: "session", Label: chatT("botchat.handSession")}}, func(next string) {
						f.err.Set("")
						f.kind.Set(next)
					})
					p := f.pick(m)
					if p.empty != "" {
						chatHint(app, chatT(p.empty))
						return
					}
					label, sig := "botchat.handSessionPick", f.task
					if kind == "issue" {
						label, sig = "botchat.handWorkspace", f.repo
					}
					ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
						chatFieldLabel(app, label)
						shown := ui.NewSignal(p.target)
						options := p.options
						if p.gone {
							options = append([]string{""}, options...)
						}
						ui.SelectNamed(shown, options, func(v string) string {
							if v == "" {
								return i18n.T("botchat.handChoose")
							}
							return p.names[v]
						}).Label(func() string { return i18n.T(label) }).Style(s.Width(s.Fill))
						ui.Watch(shown.Get, func(v, prev string) {
							if v != "" && v != p.target {
								f.err.Set("")
								sig.Set(v)
							}
						})
					})
					if kind == "issue" {
						ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
							chatFieldLabel(app, "botchat.handCardTitle")
							ui.TextInput(f.title).MaxLength(chatTitleLimit).Label(func() string { return i18n.T("botchat.handCardTitle") }).Style(inputStyle(app), s.Width(s.Fill))
						})
					}
					if p.gone {
						chatErrorLine(app, chatT("botchat.handGone"))
					}
					if p.where != "" {
						chatHint(app, func() string { return chatFill(i18n.T("botchat.handWhere"), "where", p.where) })
					}
				})
				ui.Column().Style(s.Width(s.Fill), s.Padding(10, 12), s.Gap(4), s.Radius(8), s.Background(func() s.Color { return app.Palette.Get().Inset })).Children(func() {
					chatHint(app, chatT("botchat.handCarries"))
					ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(160)).Children(func() {
						ui.Dynamic(func() {
							p := f.pick(m)
							text, failed := f.preview.Get(), f.previewErr.Get()
							if p.empty != "" {
								text = f.source.Text
							}
							switch {
							case text != "":
								ui.Text(text).Selectable().Style(s.Width(s.Fill), s.Wrap(true), s.FontSize(kit.Type(app).Body), s.TextColor(chatInk(app)))
							case failed != "":
								chatErrorLine(app, kit.Fixed(failed))
								kit.Link(app, "chat-hand-retry", chatT("botchat.retry"), func() { f.run.Set(f.run.Peek() + 1) })
							case p.target != "":
								bar := func() s.Color { return app.Palette.Get().Line }
								ui.Box().Style(s.Width(s.Percent(90)), s.Height(12), s.Margin(3, 0), s.Radius(4), s.Background(bar))
								ui.Box().Style(s.Width(s.Percent(60)), s.Height(12), s.Margin(3, 0), s.Radius(4), s.Background(bar))
							}
						})
					})
				})
				ui.Dynamic(func() {
					if f.pick(m).empty == "" {
						key := "botchat.handSessionHint"
						if f.kind.Get() == "issue" {
							key = "botchat.handIssueHint"
						}
						chatHint(app, chatT(key))
					}
					if msg := f.err.Get(); msg != "" {
						chatErrorLine(app, kit.Fixed(msg))
					}
				})
			})
		})
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.End), s.Gap(8)).Children(func() {
			kit.Button(app, kit.ButtonProps{Key: "chat-hand-cancel", Label: chatT("kit.cancel"), OnClick: func() { c.handOpen.Set(false) }})
			kit.Button(app, kit.ButtonProps{Key: "chat-hand-send", Label: chatT("botchat.handSend"), Tone: kit.Primary,
				Disabled: func() bool {
					p := f.pick(m)
					return f.busy.Get() || p.empty != "" || p.target == "" || f.preview.Get() == "" ||
						f.kind.Get() == "issue" && strings.TrimSpace(f.title.Get()) == ""
				},
				OnClick: func() { chatHandSend(m, f, f.pick(m).target) }})
		})
	})
}
