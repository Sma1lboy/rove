package inbox

import (
	"sort"
	"strings"

	"rove-native/internal/i18n"
)

const (
	SectionDecisions  = "decisions"
	SectionExceptions = "exceptions"
	SectionReview     = "review"
	SectionLater      = "later"
)

var Sections = []string{SectionDecisions, SectionExceptions, SectionReview, SectionLater}

type Mark string

const (
	MarkAlert    Mark = "!"
	MarkQuestion Mark = "?"
	MarkCheck    Mark = "✓"
	MarkClock    Mark = "◷"
	MarkDead     Mark = "†"
	MarkRetry    Mark = "↻"
)

type Badge struct {
	Mark     Mark
	Tone     string
	StateKey string
}

func InboxBadge(state string, interrupted, owed bool) Badge {
	if owed {
		return Badge{MarkAlert, "warning", "inbox.state.answerWaiting"}
	}
	if interrupted {
		return Badge{MarkAlert, "attention", "inbox.state.interrupted"}
	}
	switch state {
	case "permission_needed":
		return Badge{MarkQuestion, "warning", "inbox.state.needsInput"}
	case "turn_complete":
		return Badge{MarkCheck, "success", "inbox.state.done"}
	case "rate_limited":
		return Badge{MarkClock, "warning", "inbox.state.rateLimited"}
	case "dead":
		return Badge{MarkDead, "attention", "inbox.state.dead"}
	case "restored":
		return Badge{MarkAlert, "attention", "inbox.state.restored"}
	case "decision_needed":
		return Badge{MarkQuestion, "warning", "inbox.state.decision"}
	case "routine_failed":
		return Badge{MarkRetry, "attention", "inbox.state.routineFailed"}
	case "report_missing":
		return Badge{MarkAlert, "warning", "inbox.state.reportMissing"}
	default:
		return Badge{MarkAlert, "attention", "inbox.state.error"}
	}
}

func isRoutineState(state string) bool { return state == "routine_failed" }

func SectionOf(a Attention) string {
	if a.State == "decision_needed" {
		return SectionDecisions
	}
	if a.Later {
		return SectionLater
	}
	if a.State == "permission_needed" {
		return SectionDecisions
	}
	if a.State == "turn_complete" {
		return SectionReview
	}
	return SectionExceptions
}

func AttentionKey(a Attention) string {
	if a.EpisodeKey != "" {
		return a.EpisodeKey
	}
	return a.TaskID + ":" + a.TabID
}

func AvailableAttention(p Payload, tabs map[string][]Tab) []Attention {
	live := map[string]bool{}
	for _, t := range p.Tasks {
		if !t.Deleting {
			live[t.ID] = true
		}
	}
	out := make([]Attention, 0, len(p.Attention))
	for _, row := range p.Attention {
		if row.GateID != "" || row.State == "decision_needed" || isRoutineState(row.State) {
			out = append(out, row)
			continue
		}
		if row.TaskID == "" || !live[row.TaskID] {
			continue
		}
		if row.State == "report_missing" || row.TabID == "" {
			out = append(out, row)
			continue
		}
		if list, ok := tabs[row.TaskID]; ok {
			found := false
			for _, tb := range list {
				if tb.ID == row.TabID {
					found = true
					break
				}
			}
			if !found {
				continue
			}
		}
		out = append(out, row)
	}
	return out
}

func SortAttention(rows []Attention, taskOrder []string) []Attention {
	rank := map[string]int{}
	for i, id := range taskOrder {
		rank[id] = i
	}
	band := func(a Attention) int {
		switch SectionOf(a) {
		case SectionDecisions:
			return 0
		case SectionExceptions:
			return 1
		case SectionReview:
			return 2
		default:
			return 3
		}
	}
	out := append([]Attention(nil), rows...)
	sort.SliceStable(out, func(i, j int) bool {
		a, b := out[i], out[j]
		if band(a) != band(b) {
			return band(a) < band(b)
		}
		if a.At != b.At {
			return a.At < b.At
		}
		ra, oka := rank[a.TaskID]
		rb, okb := rank[b.TaskID]
		if !oka {
			ra = int(^uint(0) >> 1)
		}
		if !okb {
			rb = int(^uint(0) >> 1)
		}
		if ra != rb {
			return ra < rb
		}
		return AttentionKey(a) < AttentionKey(b)
	})
	return out
}

func isBot(t Task) bool          { return t.Connector == "bot" }
func isConversation(t Task) bool { return t.Connector == "bot-chat" }
func chatsAsBot(t Task) bool     { return isBot(t) || isConversation(t) }

func BotFamily(bot Task, tasks []Task) []Task {
	ids := map[string]bool{bot.ID: true}
	var out []Task
	for grew := true; grew; {
		grew = false
		for _, task := range tasks {
			if ids[task.ID] {
				continue
			}
			fromParent := task.ParentTaskID != "" && ids[task.ParentTaskID]
			fromDispatcher := task.DispatcherTaskID != "" && ids[task.DispatcherTaskID]
			if !fromParent && !fromDispatcher {
				continue
			}
			ids[task.ID] = true
			out = append(out, task)
			grew = true
		}
	}
	return out
}

func BotOwners(tasks []Task) map[string]Task {
	owners := map[string]Task{}
	for _, bot := range tasks {
		if !isBot(bot) || bot.Archived {
			continue
		}
		owners[bot.ID] = bot
		for _, row := range BotFamily(bot, tasks) {
			owners[row.ID] = bot
		}
	}
	return owners
}

func repoFolder(repo string) string {
	s := strings.TrimRight(repo, "/\\")
	if i := strings.LastIndexAny(s, "/\\"); i >= 0 {
		return s[i+1:]
	}
	return s
}

func projectName(task Task) string {
	if chatsAsBot(task) {
		return i18n.Peek("inbox.botProject")
	}
	if task.NoProject {
		return ""
	}
	return repoFolder(task.Repo)
}

type Card struct {
	Key        string
	Section    string
	TaskID     string
	TabID      string
	Project    string
	Label      string
	Subtitle   string
	At         float64
	Attention  *Attention
	Owed       bool
	Gate       *Gate
	GroupGates []Gate
	Bot        *Task
	Task       *Task
}

func BuildCards(p Payload, tabs map[string][]Tab, skipped map[string]bool) []Card {
	tasks := make(map[string]Task, len(p.Tasks))
	taskOrder := make([]string, 0, len(p.Tasks))
	for _, t := range p.Tasks {
		tasks[t.ID] = t
		taskOrder = append(taskOrder, t.ID)
	}
	owners := BotOwners(p.Tasks)
	gatesByID := make(map[string]Gate, len(p.Gates))
	for _, g := range p.Gates {
		gatesByID[g.ID] = g
	}
	filtered := make([]Attention, 0, len(p.Attention))
	for _, row := range p.Attention {
		if row.GateID != "" && skipped[row.GateID] {
			continue
		}
		filtered = append(filtered, row)
	}
	rows := SortAttention(AvailableAttention(Payload{Tasks: p.Tasks, Attention: filtered}, tabs), taskOrder)
	tabTitle := func(taskID, tabID string) string {
		if taskID == "" || tabID == "" {
			return ""
		}
		for _, tb := range tabs[taskID] {
			if tb.ID == tabID {
				return tb.Title
			}
		}
		return ""
	}
	shownGroups := map[string]bool{}
	out := make([]Card, 0, len(rows))
	for i := range rows {
		row := rows[i]
		task, hasTask := tasks[row.TaskID]
		bot, hasBot := owners[row.TaskID]
		var gatePtr *Gate
		var found Gate
		hasGate := false
		if row.GateID != "" {
			if g, ok := gatesByID[row.GateID]; ok {
				found = g
				hasGate = true
				gatePtr = &found
			}
		}
		owed := hasGate && found.Status == "answered"
		group := ""
		if !owed && hasGate {
			group = found.Group
		}
		if group != "" {
			if shownGroups[group] {
				continue
			}
			shownGroups[group] = true
		}
		key := ""
		if group != "" {
			key = "a:gates:" + group
		} else {
			part := row.EpisodeKey
			if part == "" {
				part = row.GateID
			}
			if part == "" {
				part = row.DeliveryID
			}
			if part == "" {
				part = row.AutomationID
			}
			if part == "" {
				part = row.TaskID + ":" + row.TabID
			}
			key = "a:" + part
		}
		tabID := row.TabID
		if tabID == "" && hasGate && found.TabID != "" {
			tabID = found.TabID
		}
		card := Card{
			Key:     key,
			Section: SectionOf(row),
			TaskID:  row.TaskID,
			TabID:   tabID,
			At:      row.At,
			Attention: func() *Attention {
				cp := row
				return &cp
			}(),
			Owed: owed,
			Gate: gatePtr,
		}
		if hasTask {
			if hasBot && bot.ID != task.ID {
				card.Project = bot.Label
			} else {
				card.Project = projectName(task)
			}
			card.Label = task.Label
			if card.Label == "" {
				card.Label = task.Title
			}
			card.Task = &task
			if hasBot {
				botCopy := bot
				card.Bot = &botCopy
			}
		} else {
			card.Label = row.Label
			if card.Label == "" {
				card.Label = row.TaskID
			}
		}
		switch {
		case hasGate && found.Question != "":
			card.Subtitle = found.Question
		case tabTitle(row.TaskID, row.TabID) != "":
			card.Subtitle = tabTitle(row.TaskID, row.TabID)
		case hasTask:
			card.Subtitle = task.Branch
		}
		if found.Group != "" {
			for _, g := range p.Gates {
				if g.Group == found.Group && g.Status == "open" {
					card.GroupGates = append(card.GroupGates, g)
				}
			}
			if len(card.GroupGates) == 0 {
				card.GroupGates = []Gate{found}
			}
		} else if hasGate {
			card.GroupGates = []Gate{found}
		}
		out = append(out, card)
	}
	return out
}

const (
	PeekReply    = "reply"
	PeekMenu     = "menu"
	PeekGate     = "gate"
	PeekOwed     = "owed"
	PeekReadonly = "readonly"
	PeekMessage  = "message"
)

type Peek struct {
	Key    string
	TaskID string
	TabID  string
	Mode   string
	Gates  []Gate
}

func tabAtMenu(task Task, tabID string) bool {
	status, ok := task.TabStatus[tabID]
	return ok && status.Kind == "needs-input"
}

func BuildPeek(card Card, p Payload) *Peek {
	row := card.Attention
	if row == nil {
		return nil
	}
	var task Task
	hasTask := false
	for _, t := range p.Tasks {
		if t.ID == card.TaskID {
			task = t
			hasTask = true
			break
		}
	}
	var found *Gate
	for i := range p.Gates {
		if p.Gates[i].ID == row.GateID {
			g := p.Gates[i]
			found = &g
			break
		}
	}
	var gate *Gate
	var owed *Gate
	if found != nil {
		if found.Status == "open" {
			gate = found
		}
		if found.Status == "answered" {
			owed = found
		}
	}
	tabID := card.TabID
	if tabID == "" && found != nil {
		tabID = found.TabID
	}
	if !hasTask || (task.Machine != nil && task.Machine.Stale) || row.Pane != "" || isRoutineState(row.State) {
		return nil
	}
	if row.GateID != "" && found == nil {
		return nil
	}
	if tabID == "" && found == nil {
		if task.Connector == "inbox" {
			return &Peek{Key: card.Key, TaskID: card.TaskID, Mode: PeekMessage}
		}
		return nil
	}
	mode := PeekReply
	switch {
	case gate != nil:
		mode = PeekGate
	case owed != nil:
		mode = PeekOwed
	case row.State == "dead":
		mode = PeekReadonly
	case row.State == "permission_needed" || tabAtMenu(task, tabID):
		mode = PeekMenu
	}
	peek := &Peek{Key: card.Key, TaskID: card.TaskID, TabID: tabID, Mode: mode}
	if gate != nil && gate.Group != "" {
		for _, g := range p.Gates {
			if g.Group == gate.Group && g.Status == "open" {
				peek.Gates = append(peek.Gates, g)
			}
		}
		if len(peek.Gates) == 0 {
			peek.Gates = []Gate{*gate}
		}
	} else if found != nil {
		peek.Gates = []Gate{*found}
	}
	return peek
}

func GroupCards(cards []Card) []struct {
	Section string
	Cards   []Card
} {
	out := make([]struct {
		Section string
		Cards   []Card
	}, 0, len(Sections))
	for _, sec := range Sections {
		var group []Card
		for _, c := range cards {
			if c.Section == sec {
				group = append(group, c)
			}
		}
		if len(group) > 0 {
			out = append(out, struct {
				Section string
				Cards   []Card
			}{sec, group})
		}
	}
	return out
}
