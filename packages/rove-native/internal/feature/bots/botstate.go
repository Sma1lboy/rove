package bots

import (
	"fmt"
	"strings"

	"rove-native/internal/avatar"
	"rove-native/internal/i18n"
)

func isBot(t Task) bool          { return t.Connector == "bot" }
func isConversation(t Task) bool { return t.Connector == "bot-chat" }

func repoFolder(repo string) string {
	s := strings.TrimRight(repo, "/\\")
	if i := strings.LastIndexAny(s, "/\\"); i >= 0 {
		return s[i+1:]
	}
	return s
}

func botID(t Task) string { return repoFolder(t.Repo) }

func BotFamily(bot Task, tasks []Task) []Task {
	ids := map[string]bool{bot.ID: true}
	var out []Task
	for grew := true; grew; {
		grew = false
		for _, t := range tasks {
			if ids[t.ID] {
				continue
			}
			fromParent := t.ParentTaskID != "" && ids[t.ParentTaskID]
			fromDispatcher := t.DispatcherTaskID != "" && ids[t.DispatcherTaskID]
			if !fromParent && !fromDispatcher {
				continue
			}
			ids[t.ID] = true
			out = append(out, t)
			grew = true
		}
	}
	return out
}

func openAsks(bot Task, tasks []Task, gates []Gate) []Gate {
	ids := map[string]bool{bot.ID: true}
	for _, t := range BotFamily(bot, tasks) {
		ids[t.ID] = true
	}
	var out []Gate
	for _, g := range gates {
		if g.Status == "open" && ids[g.TaskID] {
			out = append(out, g)
		}
	}
	return out
}

func botNeedsCount(bot Task, tasks []Task, gates []Gate) int {
	asks := openAsks(bot, tasks, gates)
	asked := map[string]bool{}
	for _, g := range asks {
		asked[g.TaskID] = true
	}
	stuck := 0
	for _, row := range BotFamily(bot, tasks) {
		if !isLiving(row) || isRunning(row) {
			continue
		}
		waiting := row.RowStatus != nil && row.RowStatus.Kind == "needs-input"
		if isError(row) || (waiting && !asked[row.ID]) {
			stuck++
		}
	}
	return len(asks) + stuck
}

func isLiving(row Task) bool {
	if row.Archived || row.Deleting {
		return false
	}
	return row.Status != "done" && row.Status != "canceled"
}

func isError(row Task) bool {
	return (row.RowStatus != nil && row.RowStatus.Kind == "attention") || row.Status == "error"
}

func isRunning(row Task) bool {
	if row.RowStatus == nil {
		return false
	}
	if row.RowStatus.Kind == "running" {
		return true
	}
	return row.RowStatus.Kind == "busy" && row.RowStatus.Reason != "deleting"
}

type Action string

const (
	ActionIdle    Action = "idle"
	ActionWorking Action = "working"
	ActionWaiting Action = "waiting"
	ActionDone    Action = "done"
)

func botAction(status *Status, asks int) Action {
	if asks > 0 || (status != nil && status.Kind == "needs-input") {
		return ActionWaiting
	}
	if status != nil && status.Kind == "running" {
		return ActionWorking
	}
	if status != nil && status.Kind == "unseen" {
		return ActionDone
	}
	return ActionIdle
}

func botMood(task Task, asks int) Action {
	action := botAction(task.RowStatus, asks)
	if action == ActionDone || (action == ActionWorking && task.BotSaid != nil && task.BotSaid.Quiet) {
		return ActionIdle
	}
	return action
}

func botTrouble(task Task) string {
	status := task.RowStatus
	if (status == nil || status.Kind != "attention") && task.Status != "error" {
		return ""
	}
	reason := ""
	if status != nil {
		reason = status.Reason
	}
	switch reason {
	case "rate_limited":
		if status != nil && status.AutoResumes {
			return i18n.Peek("bots.troubleUsageResumes")
		}
		return i18n.Peek("bots.troubleUsage")
	case "dead":
		return i18n.Peek("bots.troubleStopped")
	case "restored":
		return i18n.Peek("bots.troubleRestored")
	case "delete_failed":
		return i18n.Peek("bots.troubleDelete")
	default:
		return i18n.Peek("bots.troubleFailed")
	}
}

type BotLine struct {
	Kind    string
	Text    string
	Trouble string
	Unread  bool
}

func botLine(task Task, asks int) BotLine {
	mood := botMood(task, asks)
	trouble := botTrouble(task)
	unread := botAction(task.RowStatus, asks) == ActionDone && task.BotSaid != nil && task.BotSaid.Fresh
	if mood == ActionWaiting || mood == ActionWorking {
		return BotLine{Kind: string(mood), Text: i18n.Peek("bots." + string(mood)), Trouble: trouble, Unread: unread}
	}
	if task.BotSaid == nil || task.BotSaid.Text == "" {
		return BotLine{Kind: "none", Trouble: trouble, Unread: unread}
	}
	text := task.BotSaid.Text
	if task.BotSaid.From == "you" {
		text = fmt.Sprintf(i18n.Peek("bots.saidYou"), text)
	}
	return BotLine{Kind: "said", Text: text, Trouble: trouble, Unread: unread}
}

func botStateLabel(task Task, asks int) string {
	if task.RowStatus != nil && task.RowStatus.Kind == "busy" && task.RowStatus.Reason == "deleting" {
		return i18n.Peek("bots.deleting")
	}
	line := botLine(task, asks)
	if line.Kind == "waiting" || line.Kind == "working" {
		return line.Text
	}
	return line.Trouble
}

func botPose(task Task, asks int) avatar.Pose {
	action := botAction(task.RowStatus, asks)
	if action == ActionWaiting {
		return avatar.Waiting
	}
	if task.RowStatus != nil && task.RowStatus.Kind == "attention" {
		if task.RowStatus.Reason == "rate_limited" && task.RowStatus.AutoResumes {
			return avatar.Asleep
		}
		return avatar.Failed
	}
	if task.Status == "error" && action == ActionIdle {
		return avatar.Failed
	}
	if action == ActionWorking && task.BotSaid != nil && task.BotSaid.Quiet {
		return avatar.Idle
	}
	switch action {
	case ActionWorking:
		return avatar.Working
	case ActionDone:
		return avatar.Done
	default:
		return avatar.Idle
	}
}

func canGroup(task Task) bool {
	return isBot(task) && !task.Deleting && !task.Archived
}

type Directory struct {
	Visible []Task
	Hidden  []Task
	CountV  int
	CountH  int
	Empty   bool
	Term    string
}

func engineLabel(id string) string {
	switch strings.ToLower(id) {
	case "claude":
		return "Claude"
	case "codex":
		return "Codex"
	case "magpie":
		return "Magpie"
	case "opencode":
		return "OpenCode"
	case "":
		return ""
	}
	r := []rune(id)
	r[0] = []rune(strings.ToUpper(string(r[0])))[0]
	return string(r)
}

func botDetails(task Task) string {
	parts := []string{}
	if task.Engine != nil && task.Engine.Name != "" {
		parts = append(parts, task.Engine.Name)
	}
	if task.Model != "" {
		parts = append(parts, task.Model)
	}
	if repo := repoFolder(task.Repo); repo != "" {
		parts = append(parts, repo)
	}
	return strings.Join(parts, " · ")
}

func BotDirectory(p Payload, tab, query string) Directory {
	var visible, hidden []Task
	for _, t := range p.Tasks {
		if isBot(t) && !t.Archived {
			visible = append(visible, t)
		}
	}
	for _, t := range p.Archived {
		if isBot(t) {
			hidden = append(hidden, t)
		}
	}
	term := strings.ToLower(strings.TrimSpace(query))
	pick := func(list []Task) []Task {
		if term == "" {
			return list
		}
		out := make([]Task, 0, len(list))
		for _, t := range list {
			hay := strings.ToLower(t.Name() + " " + botDetails(t) + " " + t.Model)
			if strings.Contains(hay, term) {
				out = append(out, t)
			}
		}
		return out
	}
	rows := pick(visible)
	if tab == "hidden" {
		rows = pick(hidden)
	}
	return Directory{
		Visible: rows,
		Hidden:  hidden,
		CountV:  len(visible),
		CountH:  len(hidden),
		Empty:   len(visible) == 0 && len(hidden) == 0,
		Term:    term,
	}
}

func (m *Model) botByID(id string) (Task, bool) {
	p := m.Payload.Peek()
	for _, t := range p.Tasks {
		if t.ID == id && isBot(t) {
			return t, true
		}
	}
	return Task{}, false
}

func (m *Model) asksOf(bot Task) int {
	return botNeedsCount(bot, m.Payload.Peek().Tasks, m.Payload.Peek().Gates)
}
