package inbox

import (
	"slices"
	"strings"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

const recentMax = 6

type Card struct {
	Key     string
	Section string
	TaskID  string
	TabID   string
	Project string
	Label   string
	Sub     string
	At      float64
	Row     *state.Attention
	Owed    bool
	Bot     *state.Task
	Task    *state.Task
}

type index struct {
	tasks  map[string]state.Task
	owners map[string]state.Task
	gates  map[string]state.Gate
	tabs   map[string][]state.Tab
}

func indexOf(p state.Payload, tabs map[string][]state.Tab) index {
	ix := index{
		tasks:  make(map[string]state.Task, len(p.Tasks)),
		owners: botOwners(p.Tasks),
		gates:  make(map[string]state.Gate, len(p.Gates)),
		tabs:   tabs,
	}
	for _, t := range p.Tasks {
		ix.tasks[t.ID] = t
	}
	for _, g := range p.Gates {
		ix.gates[g.ID] = g
	}
	return ix
}

func (ix index) tabTitle(taskID, tabID string) string {
	for _, tab := range ix.tabs[taskID] {
		if tabID != "" && tab.ID == tabID {
			return tab.Title
		}
	}
	return ""
}

func (ix index) identify(c *Card, fallback string) {
	task, ok := ix.tasks[c.TaskID]
	if !ok {
		c.Label = fallback
		return
	}
	c.Task, c.Label = &task, task.Name()
	c.Project = ix.project(task)
	if bot, ok := ix.owners[task.ID]; ok {
		c.Bot = &bot
		if bot.ID != task.ID {
			c.Project = bot.Name()
		}
	}
}

func (ix index) project(task state.Task) string {
	if task.Connector == "bot" || task.Connector == "bot-chat" {
		return i18n.T("inbox.botProject")
	}
	if task.NoProject {
		return ""
	}
	name := pathTail(task.Repo, 1)
	for _, other := range ix.tasks {
		if other.Repo != task.Repo && !other.NoProject && pathTail(other.Repo, 1) == name {
			return pathTail(task.Repo, 2)
		}
	}
	return name
}

func pathTail(path string, parts int) string {
	list := strings.FieldsFunc(path, func(r rune) bool { return r == '/' || r == '\\' })
	return strings.Join(list[max(0, len(list)-parts):], "/")
}

func botOwners(tasks []state.Task) map[string]state.Task {
	owners := map[string]state.Task{}
	for _, bot := range tasks {
		if bot.Connector != "bot" || bot.Archived {
			continue
		}
		owners[bot.ID] = bot
		for grew := true; grew; {
			grew = false
			for _, t := range tasks {
				if _, done := owners[t.ID]; done {
					continue
				}
				if owners[t.ParentTaskID].ID == bot.ID || owners[t.DispatcherTaskID].ID == bot.ID {
					owners[t.ID] = bot
					grew = true
				}
			}
		}
	}
	return owners
}

func attentionCards(p state.Payload, tabs map[string][]state.Tab, skipped map[string]bool, botID string) []Card {
	ix := indexOf(p, tabs)
	p.Attention = slices.DeleteFunc(slices.Clone(p.Attention), func(a state.Attention) bool {
		return a.GateID != "" && skipped[a.GateID]
	})
	shown := map[string]bool{}
	var out []Card
	for _, row := range state.SortAttention(state.AvailableAttention(p, tabs), p.Tasks) {
		if botID != "" && ix.owners[row.TaskID].ID != botID {
			continue
		}
		gate, hasGate := ix.gates[row.GateID]
		owed := hasGate && gate.Status == "answered"
		key := ""
		switch {
		case hasGate && !owed && gate.Group != "":
			key = "a:gates:" + gate.Group
			if shown[key] {
				continue
			}
			shown[key] = true
		default:
			for _, part := range []string{row.EpisodeKey, row.GateID, row.DeliveryID, row.AutomationID, row.TaskID + ":" + row.TabID} {
				if part != "" {
					key = "a:" + part
					break
				}
			}
		}
		card := Card{Key: key, Section: state.InboxSection(row), TaskID: row.TaskID, TabID: row.TabID, At: row.At, Row: &row, Owed: owed}
		fallback := row.Label
		if fallback == "" {
			fallback = row.TaskID
		}
		ix.identify(&card, fallback)
		card.Sub = gate.Question
		if card.Sub == "" {
			card.Sub = ix.tabTitle(row.TaskID, row.TabID)
		}
		if card.Sub == "" && card.Task != nil {
			card.Sub = card.Task.Branch
		}
		out = append(out, card)
	}
	return out
}

func recentCards(p state.Payload, tabs map[string][]state.Tab, visits []state.Visit, pending []Card) []Card {
	ix := indexOf(p, tabs)
	var out []Card
	for _, v := range visits {
		if len(out) == recentMax {
			break
		}
		if _, ok := ix.tasks[v.TaskID]; !ok {
			continue
		}
		if slices.ContainsFunc(pending, func(c Card) bool {
			return c.TaskID == v.TaskID && (c.TabID == "" || v.TabID == "" || c.TabID == v.TabID)
		}) {
			continue
		}
		if list, known := tabs[v.TaskID]; known && v.TabID != "" &&
			!slices.ContainsFunc(list, func(t state.Tab) bool { return t.ID == v.TabID }) {
			continue
		}
		card := Card{Key: "r:" + v.TaskID + ":" + v.TabID, Section: "recent", TaskID: v.TaskID, TabID: v.TabID, At: v.At}
		ix.identify(&card, v.TaskID)
		card.Sub = ix.tabTitle(v.TaskID, v.TabID)
		if card.Sub == "" {
			card.Sub = card.Task.Branch
		}
		out = append(out, card)
	}
	return out
}

const (
	peekReply    = "reply"
	peekMenu     = "menu"
	peekGate     = "gate"
	peekOwed     = "owed"
	peekReadonly = "readonly"
	peekMessage  = "message"
)

type Peek struct {
	TaskID string
	TabID  string
	Mode   string
	Gates  []state.Gate
}

func buildPeek(card Card, p state.Payload) *Peek {
	row, task := card.Row, card.Task
	if row == nil || task == nil || (task.Machine != nil && task.Machine.Stale) || row.Pane != "" || state.IsRoutineState(row.State) {
		return nil
	}
	i := slices.IndexFunc(p.Gates, func(g state.Gate) bool { return row.GateID != "" && g.ID == row.GateID })
	if row.GateID != "" && i < 0 {
		return nil
	}
	peek := &Peek{TaskID: card.TaskID, TabID: card.TabID, Mode: peekReply}
	var gate state.Gate
	if i >= 0 {
		gate = p.Gates[i]
		if peek.TabID == "" {
			peek.TabID = gate.TabID
		}
		peek.Gates = []state.Gate{gate}
	}
	if peek.TabID == "" && i < 0 {
		if task.Connector != "inbox" {
			return nil
		}
		peek.Mode = peekMessage
		return peek
	}
	switch {
	case gate.Status == "open":
		peek.Mode = peekGate
		if gate.Group != "" {
			peek.Gates = slices.DeleteFunc(slices.Clone(p.Gates), func(g state.Gate) bool {
				return g.Group != gate.Group || g.Status != "open"
			})
		}
	case gate.Status == "answered":
		peek.Mode = peekOwed
	case row.State == "dead":
		peek.Mode = peekReadonly
	case row.State == "permission_needed" || task.TabStatus[peek.TabID].Kind == "needs-input":
		peek.Mode = peekMenu
	}
	return peek
}

func canHandle(card Card) bool {
	return card.Row != nil && card.Row.GateID == "" && card.Row.State != "decision_needed"
}

func badgeFor(card Card) state.Badge {
	return state.InboxBadge(card.Row.State, card.Row.Interrupted != nil, card.Owed)
}
