package files

import (
	"encoding/json"
	"fmt"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const (
	compareVerdictPoll = 15 * time.Second
	compareExcerptMax  = 400
	compareTailLines   = 6
)

type compareRead[T any] struct {
	cue    string
	value  *T
	busy   bool
	failed bool
	err    string
}

type comparePreflight struct {
	Landed bool   `json:"landed"`
	Code   string `json:"-"`
}

type compareVerdict struct {
	Verdict  string `json:"verdict"`
	Findings int    `json:"findings"`
	Current  bool   `json:"current"`
}

type compareVerdicts struct {
	Verdicts map[string]compareVerdict `json:"verdicts"`
	Unread   []string                  `json:"unread"`
}

type compareMachine struct {
	Alias        string `json:"alias"`
	HostLabel    string `json:"hostLabel"`
	State        string `json:"state"`
	Sandbox      bool   `json:"sandbox"`
	SandboxOwner string `json:"sandboxOwner"`
}

type compareMachines struct {
	Machines []compareMachine `json:"machines"`
}

type comparePrompt struct {
	Task struct {
		Prompt string `json:"prompt"`
	} `json:"task"`
}

type compareAttempt struct {
	output    compareRead[bridge.TranscriptRead]
	files     compareRead[diffFilesReply]
	preflight compareRead[comparePreflight]
	scope     string
	diff      *compareRead[previewReply]
	rows      []compareRow
	rowsOf    *previewReply
}

type compareState struct {
	rev      *ui.Signal[int]
	ctx      *ui.Context
	visible  bool
	group    string
	tick     int
	stopPoll func()

	attempts map[string]*compareAttempt
	verdicts compareRead[compareVerdicts]
	machines compareRead[compareMachines]
	promptID string
	prompt   *compareRead[comparePrompt]

	working bool
	ask     *compareAsk
	askOpen *ui.Signal[bool]
}

func (m *Model) compareStore() *compareState {
	if m.cmp != nil {
		return m.cmp
	}
	m.cmp = &compareState{
		rev:      ui.NewSignal(0),
		askOpen:  ui.NewSignal(false),
		attempts: map[string]*compareAttempt{},
		prompt:   &compareRead[comparePrompt]{},
	}
	m.app.Client.OnOpen(func() { m.dispatch(m.compareReconnected) })
	return m.cmp
}

func (m *Model) compareBump() {
	m.cmp.rev.Set(m.cmp.rev.Peek() + 1)
}

func (m *Model) compareReconnected() {
	c := m.cmp
	c.verdicts.reset()
	c.machines.reset()
	c.prompt.reset()
	for _, a := range c.attempts {
		a.output.reset()
		a.files.reset()
		a.preflight.reset()
		if a.diff != nil {
			a.diff.reset()
		}
	}
	m.compareSync()
}

func (r *compareRead[T]) reset() {
	r.cue, r.failed, r.err = "", false, ""
}

func compareFetch[T any](m *Model, r *compareRead[T], cue, op string, args any, refused func(*T, string)) {
	if r.busy || (r.cue == cue && (r.value != nil || r.failed)) {
		return
	}
	r.busy, r.cue = true, cue
	out := new(T)
	m.async(func() error { return m.do(op, args, out) }, func(err error) {
		r.busy = false
		if code := kit.ErrorCode(err); code == "MACHINE_INBOUND_DENIED" && refused != nil {
			refused(out, code)
			err = nil
		}
		if err != nil {
			r.failed, r.err = true, kit.ErrorText(err)
		} else {
			r.value, r.failed, r.err = out, false, ""
		}
		m.compareSync()
		m.compareBump()
	})
}

func compareRound(rows []state.Task, group string) []state.Task {
	var out []state.Task
	if group == "" {
		return out
	}
	for _, r := range rows {
		if r.GroupID == group && !r.Deleting && !r.Archived {
			out = append(out, r)
		}
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].CreatedAt != out[j].CreatedAt {
			return out[i].CreatedAt < out[j].CreatedAt
		}
		return out[i].Title < out[j].Title
	})
	return out
}

func compareGroupOf(rows []state.Task, arg, selected, last string) string {
	if len(compareRound(rows, arg)) > 0 {
		return arg
	}
	for _, r := range rows {
		if r.ID == selected && r.GroupID != "" {
			return r.GroupID
		}
	}
	return last
}

func compareOffline(t state.Task) bool { return t.Machine != nil && t.Machine.Stale }

func compareHasBranch(t state.Task) bool {
	return (t.OwnsBranch == nil || *t.OwnsBranch) && t.Branch != ""
}

func compareStatusCue(t state.Task) string {
	if t.RowStatus == nil {
		return ":0"
	}
	return fmt.Sprintf("%s:%.0f", t.RowStatus.Kind, t.RowStatus.Since)
}

func compareRefreshCue(t state.Task) string {
	changes, _ := json.Marshal(t.Changes)
	return string(changes) + "|" + compareStatusCue(t)
}

func compareChanges(files []diffFileRow) (scope string, out []diffFileRow, added, deleted int) {
	scope = "working"
	if !slices.ContainsFunc(files, func(f diffFileRow) bool { return f.Scope == scope }) {
		scope = "branch"
	}
	for _, f := range files {
		if f.Scope != scope {
			continue
		}
		out = append(out, f)
		if f.Added != nil {
			added += *f.Added
		}
		if f.Deleted != nil {
			deleted += *f.Deleted
		}
	}
	return
}

func (m *Model) compareAttemptOf(id string) *compareAttempt {
	a := m.cmp.attempts[id]
	if a == nil {
		a = &compareAttempt{}
		m.cmp.attempts[id] = a
	}
	return a
}

func (m *Model) compareSync() {
	c := m.cmp
	if c == nil || !c.visible {
		return
	}
	c.group = compareGroupOf(m.app.Payload.Peek().Tasks, m.app.PageArg.Peek(), m.app.Selected.Peek(), c.group)
	round := compareRound(m.app.Payload.Peek().Tasks, c.group)
	if len(round) == 0 {
		compareFetch(m, &c.machines, "once", "machines.list", nil, nil)
		return
	}
	for _, row := range round {
		if compareOffline(row) {
			continue
		}
		a := m.compareAttemptOf(row.ID)
		refresh := compareRefreshCue(row)
		compareFetch(m, &a.output, compareStatusCue(row), "output.read", map[string]any{"taskId": row.ID, "limit": 8}, nil)
		compareFetch(m, &a.files, refresh, "diff.files", map[string]any{"taskId": row.ID}, nil)
		if compareHasBranch(row) {
			compareFetch(m, &a.preflight, refresh, "task.landPreflight", map[string]any{"taskId": row.ID},
				func(p *comparePreflight, code string) { p.Code = code })
		}
		if a.files.value == nil {
			continue
		}
		scope, files, _, _ := compareChanges(a.files.value.Files)
		if len(files) == 0 {
			continue
		}
		if a.diff == nil || a.scope != scope {
			a.scope, a.diff = scope, &compareRead[previewReply]{}
		}
		compareFetch(m, a.diff, scope+"|"+refresh, "diff.file", map[string]any{"taskId": row.ID, "path": ".", "scope": scope}, nil)
	}
	if first := round[0]; !compareOffline(first) {
		if c.promptID != first.ID {
			c.promptID, c.prompt = first.ID, &compareRead[comparePrompt]{}
		}
		compareFetch(m, c.prompt, first.ID, "task.get", map[string]any{"taskId": first.ID}, nil)
	}
	if slices.ContainsFunc(round, func(t state.Task) bool { return !compareOffline(t) }) {
		ids := make([]string, len(round))
		in := map[string]bool{}
		for i, t := range round {
			ids[i], in[t.ID] = t.ID, true
		}
		var cue strings.Builder
		fmt.Fprintf(&cue, "%d|%s", c.tick, strings.Join(ids, ","))
		for _, t := range m.app.Payload.Peek().Tasks {
			if in[t.ID] || in[t.ParentTaskID] {
				fmt.Fprintf(&cue, "|%s:%s:%s", t.ID, t.Title, compareRefreshCue(t))
			}
		}
		compareFetch(m, &c.verdicts, cue.String(), "verify.verdicts", map[string]any{"taskIds": ids}, nil)
	}
}

func (m *Model) compareSchedulePoll() {
	c := m.cmp
	if c.stopPoll != nil {
		c.stopPoll()
	}
	c.stopPoll = c.ctx.After(compareVerdictPoll, func() {
		if !c.visible {
			return
		}
		if m.app.IsOpen() {
			c.tick++
			m.compareSync()
		}
		m.compareSchedulePoll()
	})
}

func compareExcerpt(reply *bridge.TranscriptRead) string {
	latest, at := "", ""
	if reply.History != nil {
		for _, msg := range reply.History.Messages {
			if msg.Role != "assistant" {
				continue
			}
			var parts []string
			for _, b := range msg.Blocks {
				if b.Type == "text" && b.Text != "" {
					parts = append(parts, b.Text)
				}
			}
			text := strings.TrimSpace(strings.Join(parts, "\n"))
			if text != "" && (latest == "" || msg.Timestamp > at) {
				latest, at = text, msg.Timestamp
			}
		}
	}
	if latest == "" && reply.Terminal != nil {
		var lines []string
		for _, l := range reply.Terminal.Tail {
			if l = strings.TrimRight(l, " \t\r\n"); l != "" {
				lines = append(lines, l)
			}
		}
		latest = strings.Join(lines[max(0, len(lines)-compareTailLines):], "\n")
	}
	if r := []rune(latest); len(r) > compareExcerptMax {
		return strings.TrimRight(string(r[:compareExcerptMax]), " \t\r\n") + "…"
	}
	return latest
}

func compareFill(key string, pairs ...any) string {
	text := i18n.Peek(key)
	for i := 0; i+1 < len(pairs); i += 2 {
		text = strings.ReplaceAll(text, "{"+fmt.Sprint(pairs[i])+"}", fmt.Sprint(pairs[i+1]))
	}
	return text
}
