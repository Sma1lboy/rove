package inbox

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"strings"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
)

func replyDraftKey(taskID, tabID string) string { return "reply/" + taskID + "/" + tabID }

func unreadableSend(err error) bool {
	var api *bridge.APIError
	if errors.As(err, &api) {
		switch api.Code {
		case "UNCONFIRMED":
			return true
		case "NOT_CONNECTED":
			return api.Sent
		}
		return false
	}
	return errors.Is(err, context.DeadlineExceeded)
}

func (m *Model) replyClaimed(ctx context.Context, draftKey, taskID, tabID, prompt string) (bridge.SendReply, error) {
	m.mu.Lock()
	once := m.onceFor[draftKey+"\x00"+prompt]
	if once == "" {
		once = newOnce()
		m.onceFor[draftKey+"\x00"+prompt] = once
	}
	m.mu.Unlock()
	var reply bridge.SendReply
	err := m.do(ctx, "tab.send", map[string]any{
		"taskId": taskID,
		"tabId":  tabID,
		"prompt": prompt,
		"aside":  true,
		"once":   once,
	}, &reply)
	if err == nil && (reply.Delivered || reply.Queued) {
		m.mu.Lock()
		delete(m.onceFor, draftKey+"\x00"+prompt)
		m.mu.Unlock()
		m.forgetSent(draftKey, prompt)
		return reply, nil
	}
	if err != nil && unreadableSend(err) {
		var api *bridge.APIError
		if errors.As(err, &api) && api.Spent {
			m.mu.Lock()
			m.onceFor[draftKey+"\x00"+prompt] = newOnce()
			m.mu.Unlock()
		}
	} else {
		m.mu.Lock()
		delete(m.onceFor, draftKey+"\x00"+prompt)
		m.mu.Unlock()
	}
	return reply, err
}

func (m *Model) forgetSent(draftKey, prompt string) {
	m.post(func() {
		sig := m.draftSignal(draftKey)
		if strings.TrimSpace(sig.Peek()) == strings.TrimSpace(prompt) {
			sig.Set("")
		}
	})
}

func (m *Model) SendReplySync(ctx context.Context, draftKey, taskID, tabID, prompt string) (bool, bridge.SendReply, error) {
	prompt = strings.TrimSpace(prompt)
	if prompt == "" {
		return false, bridge.SendReply{}, nil
	}
	key := "reply:" + taskID + "/" + tabID
	if !m.claim(key) {
		return false, bridge.SendReply{}, nil
	}
	defer m.release(key)
	reply, err := m.replyClaimed(ctx, draftKey, taskID, tabID, prompt)
	return true, reply, err
}

func (m *Model) sendReplyAsync(draftKey, taskID, tabID, prompt, label string, onSent func()) {
	prompt = strings.TrimSpace(prompt)
	if prompt == "" {
		return
	}
	key := "reply:" + taskID + "/" + tabID
	if !m.claim(key) {
		return
	}
	if !m.app.IsOpen() {
		m.release(key)
		m.toast("error", i18n.Peek("inbox.notConnected"))
		return
	}
	m.setFlag(m.Busy, key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()
		reply, err := m.replyClaimed(ctx, draftKey, taskID, tabID, prompt)
		m.post(func() {
			m.release(key)
			m.setFlag(m.Busy, key, false)
			if err == nil && (reply.Delivered || reply.Queued) {
				msg := fmt.Sprintf(i18n.Peek("inbox.replied"), label)
				m.toastNow("success", msg)
				if onSent != nil {
					onSent()
				}
				return
			}
			reason := ""
			if err != nil {
				reason = errorText(err)
			} else {
				reason = reply.Reason
			}
			msg := i18n.Peek("inbox.sendFailed")
			if reason != "" {
				msg += reason
			}
			m.toastNow("error", msg)
		})
	}()
}

func tailOf(lines []string) []string {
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
	if end-start > peekLines {
		start = end - peekLines
	}
	if start >= end {
		return nil
	}
	return rows[start:end]
}

func (m *Model) OpenPeek(key string) {
	if key == "" || m.Open.Peek() == key {
		m.ClosePeek()
		return
	}
	m.Open.Set(key)
	if card := m.cardByKey(key); card != nil && card.Attention != nil && card.Attention.Unread {
		m.episodeAsync(*card.Attention, "read")
	}
	m.tailGen++
	gen := m.tailGen
	m.Tail.Update(func(old map[string]string) map[string]string {
		next := maps.Clone(old)
		if next == nil {
			next = map[string]string{}
		}
		delete(next, key)
		return next
	})
	card := m.cardByKey(key)
	if card == nil || card.TaskID == "" {
		return
	}
	if card.Attention == nil || card.Attention.Pane != "" || isRoutineState(card.Attention.State) {
		return
	}
	if card.Task != nil && card.Task.Connector == "inbox" && card.TabID == "" {
		m.loadMessage(card.TaskID)
		return
	}
	if card.TabID == "" {
		return
	}
	taskID, tabID := card.TaskID, card.TabID
	var poll func()
	poll = func() {
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			var reply struct {
				Terminal *struct {
					Tail []string `json:"tail"`
				} `json:"terminal"`
			}
			err := m.do(ctx, "output.read", map[string]any{"taskId": taskID, "tab": tabID, "source": "terminal", "limit": peekLines}, &reply)
			m.post(func() {
				if m.tailGen != gen || m.Open.Peek() != key {
					return
				}
				val := unreadableTail
				if err == nil {
					lines := []string(nil)
					if reply.Terminal != nil {
						lines = tailOf(reply.Terminal.Tail)
					}
					val = strings.Join(lines, "\n")
				}
				m.Tail.Update(func(old map[string]string) map[string]string {
					next := maps.Clone(old)
					if next == nil {
						next = map[string]string{}
					}
					if old[key] == val {
						return next
					}
					next[key] = val
					return next
				})
				m.clock.after(2*time.Second, func() {
					m.post(func() {
						if m.tailGen == gen && m.Open.Peek() == key && m.app.Page.Peek() == "inbox" {
							poll()
						}
					})
				})
			})
		}()
	}
	poll()
}

type message struct {
	From string `json:"from"`
	Icon string `json:"icon"`
	At   string `json:"at"`
	Text string `json:"text"`
}

func (m *Model) loadMessage(taskID string) {
	m.MessageFrom.Set("")
	m.MessageBody.Set("")
	gen := m.tailGen
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var reply struct {
			From     string    `json:"from"`
			Icon     string    `json:"icon"`
			At       string    `json:"at"`
			Text     string    `json:"text"`
			Messages []message `json:"messages"`
		}
		err := m.do(ctx, "inbox.message", map[string]any{"id": taskID}, &reply)
		m.post(func() {
			if m.tailGen != gen || m.Open.Peek() == "" {
				return
			}
			if err != nil {
				m.MessageBody.Set(unreadableTail)
				return
			}
			msgs := reply.Messages
			if len(msgs) == 0 {
				msgs = []message{{From: reply.From, Icon: reply.Icon, At: reply.At, Text: reply.Text}}
			}
			for i, j := 0, len(msgs)-1; i < j; i, j = i+1, j-1 {
				msgs[i], msgs[j] = msgs[j], msgs[i]
			}
			var body []string
			from := ""
			for _, msg := range msgs {
				if from == "" {
					from = msg.From
				}
				text := strings.TrimSpace(msg.Text)
				if text == "" {
					continue
				}
				if msg.From != "" && msg.From != from {
					text = msg.From + ": " + text
				}
				body = append(body, text)
			}
			m.MessageFrom.Set(from)
			m.MessageBody.Set(strings.Join(body, "\n\n"))
		})
	}()
}

func (m *Model) ToAgentAsync(taskID string) {
	key := "toAgent:" + taskID
	if !m.claim(key) {
		return
	}
	m.setFlag(m.Busy, key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := m.do(ctx, "inbox.toAgent", map[string]any{"id": taskID}, nil)
		m.post(func() {
			m.setFlag(m.Busy, key, false)
			m.release(key)
			if err != nil {
				m.toastNow("error", errorText(err))
				return
			}
			m.toastNow("success", i18n.Peek("inbox.toAgentStarted"))
		})
	}()
}

func (m *Model) ClosePeek() {
	m.tailGen++
	if m.Open.Peek() != "" {
		m.Open.Set("")
	}
}
