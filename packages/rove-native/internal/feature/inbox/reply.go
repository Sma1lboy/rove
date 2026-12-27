package inbox

import (
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/desktop"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const (
	peekLines    = 12
	tailEvery    = 2 * time.Second
	afterSend    = 600 * time.Millisecond
	tailUnloaded = 0
	tailRead     = 1
	tailBroken   = 2
)

type tailState struct {
	text  string
	state int
}

var onceSeq atomic.Uint64

func newOnce() string {
	return "inbox-" + strconv.FormatInt(time.Now().UnixNano(), 36) + "-" + strconv.FormatUint(onceSeq.Add(1), 36)
}

func replyDraftKey(taskID, tabID string) string { return "reply/" + taskID + "/" + tabID }

func (m *Model) sendReply(card Card, peek Peek, prompt string) {
	prompt = strings.TrimSpace(prompt)
	key := "reply:" + peek.TaskID + "/" + peek.TabID
	if prompt == "" || !m.claim(key) {
		return
	}
	draftKey := replyDraftKey(peek.TaskID, peek.TabID)
	onceKey := draftKey + "\x00" + prompt
	m.mu.Lock()
	once := m.onceFor[onceKey]
	if once == "" {
		once = newOnce()
		m.onceFor[onceKey] = once
	}
	m.mu.Unlock()
	put(m.busy, key, true)
	args := map[string]any{"taskId": peek.TaskID, "tabId": peek.TabID, "prompt": prompt, "aside": true, "once": once}
	kit.Go(m.app, 60*time.Second, "tab.send", args, func(reply bridge.SendReply, err error) {
		m.release(key)
		drop(m.busy, key)
		sent := err == nil && (reply.Delivered || reply.Queued)
		m.mu.Lock()
		var api *bridge.APIError
		switch {
		case sent:
			delete(m.onceFor, onceKey)
		case kit.Uncertain(err):
			if errors.As(err, &api) && api.Spent {
				m.onceFor[onceKey] = newOnce()
			}
		default:
			delete(m.onceFor, onceKey)
		}
		m.mu.Unlock()
		if !sent {
			reason := reply.Reason
			if err != nil {
				reason = errorText(err)
			}
			kit.Toast(m.ctx, "error", i18n.T("inbox.sendFailed")+reason)
			return
		}
		if strings.TrimSpace(m.reg.TabDraft(m.app, peek.TaskID, peek.TabID)) == prompt {
			m.draft(draftKey).Set("")
			m.reg.SetTabDraft(m.app, peek.TaskID, peek.TabID, "")
		}
		kit.Toast(m.ctx, "success", fmt.Sprintf(i18n.T("inbox.replied"), card.Label))
		if canHandle(card) && card.Row.DeliveryID == "" {
			m.episode(*card.Row, "handle")
		}
		if m.peeked.Peek() == card.Key {
			m.closePeek()
		}
	})
}

func (m *Model) press(peek Peek, data string) {
	key := "press:" + peek.TaskID + "/" + peek.TabID
	if !m.claim(key) {
		return
	}
	put(m.busy, key, true)
	go func() {
		stream := peek.TaskID + "::" + peek.TabID
		input := map[string]any{"stream": stream, "data": data}
		send := func(op string, args any) error { return kit.Call(m.app, 10*time.Second, op, args, nil) }
		err := send("term.input", input)
		if kit.ErrorCode(err) != "" && !kit.Uncertain(err) && !kit.Offline(err) {
			err = send("term.attach", map[string]any{"taskId": peek.TaskID, "tabId": peek.TabID})
			if err == nil {
				err = send("term.input", input)
				_ = send("term.detach", map[string]any{"stream": stream})
			}
		}
		m.app.Post(func() {
			m.release(key)
			drop(m.busy, key)
			m.fail(err)
			if err == nil && m.ctx != nil {
				m.ctx.After(afterSend, func() { m.readTail(peek, m.gen, false) })
			}
		})
	}()
}

func tailOf(lines []string) string {
	rows := make([]string, len(lines))
	for i, l := range lines {
		rows[i] = strings.TrimRight(l, " \t\r")
	}
	end := len(rows)
	for end > 0 && rows[end-1] == "" {
		end--
	}
	start := 0
	for start < end && rows[start] == "" {
		start++
	}
	return strings.Join(rows[max(start, end-peekLines):end], "\n")
}

func (m *Model) readTail(peek Peek, gen int, again bool) {
	if gen != m.gen {
		return
	}
	next := func() {
		if again && m.ctx != nil {
			m.ctx.After(tailEvery, func() { m.readTail(peek, gen, true) })
		}
	}
	if !desktop.WindowVisible() {
		next()
		return
	}
	type output struct {
		Terminal *struct {
			Tail []string `json:"tail"`
		} `json:"terminal"`
	}
	args := map[string]any{"taskId": peek.TaskID, "tab": peek.TabID, "source": "terminal", "limit": peekLines}
	kit.Go(m.app, 10*time.Second, "output.read", args, func(reply output, err error) {
		if gen != m.gen {
			return
		}
		switch {
		case err == nil:
			var lines []string
			if reply.Terminal != nil {
				lines = reply.Terminal.Tail
			}
			m.tail.Set(tailState{text: tailOf(lines), state: tailRead})
		case m.tail.Peek().state != tailRead:
			m.tail.Set(tailState{state: tailBroken})
		}
		next()
	})
}

type messageState struct {
	from, body string
	broken     bool
}

func (m *Model) loadMessage(taskID string, gen int) {
	type message struct {
		From string `json:"from"`
		Text string `json:"text"`
	}
	type thread struct {
		message
		Messages []message `json:"messages"`
	}
	kit.Go(m.app, 10*time.Second, "inbox.message", map[string]any{"id": taskID}, func(reply thread, err error) {
		if gen != m.gen {
			return
		}
		if err != nil {
			m.message.Set(messageState{broken: true})
			return
		}
		list := reply.Messages
		if len(list) == 0 {
			list = []message{reply.message}
		}
		out := messageState{}
		var body []string
		for i := len(list) - 1; i >= 0; i-- {
			msg := list[i]
			if out.from == "" {
				out.from = msg.From
			}
			text := strings.TrimSpace(msg.Text)
			if text == "" {
				continue
			}
			if msg.From != "" && msg.From != out.from {
				text = msg.From + ": " + text
			}
			body = append(body, text)
		}
		out.body = strings.Join(body, "\n\n")
		m.message.Set(out)
	})
}

func (m *Model) toAgent(taskID string) {
	key := "toAgent:" + taskID
	if !m.claim(key) {
		return
	}
	put(m.busy, key, true)
	kit.Go(m.app, 15*time.Second, "inbox.toAgent", map[string]any{"id": taskID}, func(_ any, err error) {
		drop(m.busy, key)
		m.release(key)
		if err != nil {
			m.fail(err)
			return
		}
		kit.Toast(m.ctx, "success", i18n.T("inbox.toAgentStarted"))
	})
}

func (m *Model) closePeek() {
	m.gen++
	m.replying = nil
	m.peeked.Set("")
	m.step.Set("")
	m.faceOpen.Set("")
}

func (m *Model) togglePeek(card Card) {
	if m.peeked.Peek() == card.Key {
		m.closePeek()
		return
	}
	peek := buildPeek(card, m.app.Payload.Peek())
	m.closePeek()
	if peek == nil {
		return
	}
	m.tail.Set(tailState{})
	m.message.Set(messageState{})
	m.cursor.Set(card.Key)
	m.peeked.Set(card.Key)
	m.episode(*card.Row, "read")
	if peek.Mode == peekReply {
		_, at, _ := m.card(card.Key)
		m.replying, m.replyingAt = &card, at
		m.draft(replyDraftKey(peek.TaskID, peek.TabID)).Set(m.reg.TabDraft(m.app, peek.TaskID, peek.TabID))
		m.showField = true
	}
	switch {
	case peek.Mode == peekMessage:
		m.loadMessage(peek.TaskID, m.gen)
	case peek.TabID != "":
		m.readTail(*peek, m.gen, true)
	}
}

func (m *Model) activate(card Card) {
	if peek := buildPeek(card, m.app.Payload.Peek()); peek != nil && (len(peek.Gates) > 0 || peek.Mode == peekMessage) {
		m.togglePeek(card)
		return
	}
	m.jump(card)
}

func (m *Model) jump(card Card) {
	if card.Row != nil {
		m.episode(*card.Row, "read")
		if state.IsRoutineState(card.Row.State) {
			m.hide()
			m.app.PageArg.Set(card.Row.AutomationID)
			m.app.Page.Set("routines")
			return
		}
	}
	if card.Task == nil {
		return
	}
	review := card.Row != nil && opensChanges(card) && workToReview(card.Task, m.app.Payload.Peek().Tasks)
	m.hide()
	m.app.Select(card.TaskID)
	m.app.Page.Set("")
	if card.TabID != "" && m.reg.SelectTab != nil {
		m.reg.SelectTab(m.app, card.TaskID, card.TabID)
	}
	if review {
		m.app.RightPanel.Set("changes")
	}
}

func opensChanges(card Card) bool {
	task := card.Task
	if card.Row.State != "turn_complete" || card.Row.GateID != "" {
		return false
	}
	for _, tab := range task.TabStatus {
		if tab.Kind == "needs-input" {
			return false
		}
	}
	return task.RowStatus == nil || task.RowStatus.Kind != "needs-input"
}

// workToReview is rove-web's rule in review/pr-strip.ts.
func workToReview(task *state.Task, all []state.Task) bool {
	owns := task.OwnsBranch != nil && *task.OwnsBranch
	away := task.Machine != nil && task.Machine.Stale || task.WorkspaceOn != "" && !owns
	ownsCode := task.Kind == "task" || task.WorkspaceOn != "" && owns
	c := task.Changes
	if !ownsCode || away || task.NoWorktree || task.Archived || c == nil || c.Unreadable {
		return false
	}
	if c.Added+c.Deleted == 0 && c.Ahead <= 0 {
		return false
	}
	return !prSettled(task, all)
}

// prSettled: the merged pull request already holds everything in the checkout.
func prSettled(task *state.Task, all []state.Task) bool {
	pr, c := task.PR, task.Changes
	if task.ExtraRepoCount > 0 || pr == nil || pr.Lifecycle != "merged" || pr.HeadSHA == "" || c.Added+c.Deleted > 0 || c.Head != pr.HeadSHA {
		return false
	}
	machine := func(t *state.Task) string {
		if t.Machine == nil {
			return ""
		}
		return t.Machine.ID
	}
	return !slices.ContainsFunc(all, func(row state.Task) bool {
		return machine(&row) == machine(task) && row.Kind == "task" && row.Repo == task.Repo && row.Branch == pr.BaseRef
	})
}
