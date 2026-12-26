package inbox

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/desktop"
	"rove-native/internal/i18n"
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

func mayHaveArrived(err error) bool {
	var api *bridge.APIError
	if errors.As(err, &api) {
		return api.Code == "UNCONFIRMED" || (api.Code == "NOT_CONNECTED" && api.Sent)
	}
	return errors.Is(err, context.DeadlineExceeded)
}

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
	var reply bridge.SendReply
	args := map[string]any{"taskId": peek.TaskID, "tabId": peek.TabID, "prompt": prompt, "aside": true, "once": once}
	m.call(60*time.Second, "tab.send", args, &reply, func(err error) {
		m.release(key)
		drop(m.busy, key)
		sent := err == nil && (reply.Delivered || reply.Queued)
		m.mu.Lock()
		var api *bridge.APIError
		switch {
		case sent:
			delete(m.onceFor, onceKey)
		case mayHaveArrived(err):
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
			m.toast("error", i18n.T("inbox.sendFailed")+reason)
			return
		}
		if sig := m.draft(draftKey); strings.TrimSpace(sig.Peek()) == prompt {
			sig.Set("")
		}
		m.toast("success", fmt.Sprintf(i18n.T("inbox.replied"), card.Label))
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
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		stream := peek.TaskID + "::" + peek.TabID
		input := map[string]any{"stream": stream, "data": data}
		err := m.app.Client.Request(ctx, "term.input", input, nil)
		var api *bridge.APIError
		if errors.As(err, &api) && !mayHaveArrived(err) && api.Code != "NOT_CONNECTED" {
			err = m.app.Client.Request(ctx, "term.attach", map[string]any{"taskId": peek.TaskID, "tabId": peek.TabID}, nil)
			if err == nil {
				err = m.app.Client.Request(ctx, "term.input", input, nil)
				_ = m.app.Client.Request(ctx, "term.detach", map[string]any{"stream": stream}, nil)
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
	var reply struct {
		Terminal *struct {
			Tail []string `json:"tail"`
		} `json:"terminal"`
	}
	args := map[string]any{"taskId": peek.TaskID, "tab": peek.TabID, "source": "terminal", "limit": peekLines}
	m.call(10*time.Second, "output.read", args, &reply, func(err error) {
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
	var reply struct {
		message
		Messages []message `json:"messages"`
	}
	m.call(10*time.Second, "inbox.message", map[string]any{"id": taskID}, &reply, func(err error) {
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
	m.call(15*time.Second, "inbox.toAgent", map[string]any{"id": taskID}, nil, func(err error) {
		drop(m.busy, key)
		m.release(key)
		if err != nil {
			m.fail(err)
			return
		}
		m.toast("success", i18n.T("inbox.toAgentStarted"))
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
	review := card.Row != nil && opensChanges(card)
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
	if card.Row.State != "turn_complete" || card.Row.GateID != "" || task.Archived || task.Changes == nil || task.Changes.Unreadable {
		return false
	}
	for _, tab := range task.TabStatus {
		if tab.Kind == "needs-input" {
			return false
		}
	}
	if task.RowStatus != nil && task.RowStatus.Kind == "needs-input" {
		return false
	}
	dirty := task.Changes.Added+task.Changes.Deleted > 0
	merged := task.PR != nil && task.PR.Lifecycle == "merged"
	return dirty || (task.Changes.Ahead > 0 && !merged)
}
