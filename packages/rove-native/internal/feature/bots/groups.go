package bots

import (
	"context"
	"encoding/json"
	"reflect"
	"strings"
	"time"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

func (m *Model) refreshGroups() {
	if !m.app.IsOpen() {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Groups []BotGroup `json:"groups"`
		}
		err := m.do(ctx, "bots.groups", map[string]any{}, &reply)
		m.post(func() {
			if err != nil {
				m.GroupsErr.Set(kit.ErrorText(err))
				if !m.GroupsLoaded.Peek() {
					m.GroupsLoaded.Set(true)
				}
				return
			}
			m.GroupsErr.Set("")
			m.GroupsLoaded.Set(true)
			m.GroupList.Set(reply.Groups)
		})
	}()
}

func (m *Model) findGroup(id string) (BotGroup, bool) {
	for _, g := range m.GroupList.Peek() {
		if g.ID == id {
			return g, true
		}
	}
	return BotGroup{}, false
}

func (m *Model) OpenGroup(id string) {
	m.GroupID.Set(id)
	m.SideOpen.Set(false)
	m.SideTab.Set("members")
	m.History.Set(nil)
	m.Thread.Set(GroupThread{})
	m.Turns.Set(nil)
	m.ThreadRoot.Set("")
	m.ThreadTurns.Set(nil)
	m.ThreadList.Set(nil)
	m.syncTurns()
	m.loadThreads(id)
	m.Board.Set(GroupBoard{})
	m.BoardErr.Set("")
	m.setHandoffSource(HandoffSource{})
	m.chatOpen(id)
	m.loadGroup(id, true)
	m.StartGroupPoll(id)
}

func setThreadIfChanged(m *Model, th GroupThread) {
	if reflect.DeepEqual(m.Thread.Peek(), th) {
		return
	}
	m.Thread.Set(th)
	m.syncTurns()
	m.chatLatest(th)
}

func (m *Model) CloseGroup() {
	m.mu.Lock()
	m.groupPollGen++
	m.mu.Unlock()
	m.GroupID.Set("")
	m.ThreadRoot.Set("")
}

func (m *Model) loadGroup(id string, withHistory bool) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var th GroupThread
		err := m.do(ctx, "bots.groupRead", map[string]any{"id": id}, &th)
		if err != nil {
			m.post(func() {
				m.chatReadFailed(id, err)
			})
			return
		}
		m.post(func() {
			if m.GroupID.Peek() != id {
				return
			}
			m.GroupsErr.Set("")
			setThreadIfChanged(m, th)
			m.chatReadOK(id, th)
			if withHistory {
				m.chatLoad(id, chatLatestSeq)
			}
		})
		m.loadGroupInfo(id)
		m.loadBoard(id)
	}()
}

func (m *Model) loadGroupInfo(id string) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	var reply struct {
		Members []struct {
			TaskID string `json:"taskId"`
			Role   string `json:"role"`
		} `json:"members"`
	}
	if err := m.do(ctx, "bots.groupInfo", map[string]any{"id": id}, &reply); err != nil {
		return
	}
	roles := map[string]string{}
	for _, row := range reply.Members {
		roles[row.TaskID] = row.Role
	}
	m.post(func() {
		if m.GroupID.Peek() == id {
			m.GroupInfo.Set(roles)
		}
	})
}

func (m *Model) StartGroupPoll(id string) {
	m.mu.Lock()
	m.groupPollGen++
	gen := m.groupPollGen
	m.mu.Unlock()
	go m.pollGroup(id, gen, 0)
}

func (m *Model) pollGroup(id string, gen int, delay time.Duration) {
	if delay > 0 {
		time.Sleep(delay)
	}
	m.mu.Lock()
	current := m.groupPollGen == gen
	m.mu.Unlock()
	if !current || m.GroupID.Peek() != id || m.app.Page.Peek() != "bots" {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	var th GroupThread
	err := m.do(ctx, "bots.groupRead", map[string]any{"id": id}, &th)
	cancel()
	if err != nil {
		m.post(func() {
			if m.GroupID.Peek() != id {
				return
			}
			m.chatReadFailed(id, err)
			go m.pollGroup(id, gen, 3000*time.Millisecond)
		})
		return
	}
	waiting := threadBusy(th)
	writing := len(chatTyping(th.Turn, th.Runs)) > 0
	m.post(func() {
		m.mu.Lock()
		current := m.groupPollGen == gen
		m.mu.Unlock()
		if !current || m.GroupID.Peek() != id {
			return
		}
		old := m.Thread.Peek()
		setThreadIfChanged(m, th)
		m.chatReadOK(id, th)
		if root := m.ThreadRoot.Peek(); root != "" {
			m.loadThread(id, root)
		}
		if old.Turn != nil && th.Turn != nil && old.Turn.Seq != th.Turn.Seq && th.Turn.Seq > 0 {
			m.loadBoard(id)
		}
		if old.Group.Updated != th.Group.Updated && th.Group.Updated > 0 {
			m.refreshGroups()
		}
		d := 3000 * time.Millisecond
		switch {
		case writing:
			d = 350 * time.Millisecond
		case waiting:
			d = 900 * time.Millisecond
		}
		go m.pollGroup(id, gen, d)
	})
}

func (m *Model) loadBoard(id string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var b GroupBoard
		err := m.do(ctx, "bots.boardRead", map[string]any{"id": id}, &b)
		m.post(func() {
			if m.GroupID.Peek() != id {
				return
			}
			if err != nil {
				m.BoardErr.Set(kit.ErrorText(err))
				return
			}
			m.Board.Set(b)
		})
	}()
}

func groupDraftKey(id string, thread ...string) string {
	if len(thread) > 0 && thread[0] != "" {
		return "group/" + id + "#" + thread[0]
	}
	return "group/" + id
}

func (m *Model) sendGroup(id, text string, updated int64, replyTo, thread string, files []GroupFile) {
	text = strings.TrimSpace(text)
	if text == "" || id == "" {
		return
	}
	key := "group-send:" + id
	if !m.claim(key) {
		return
	}
	m.setBusy(key, true)
	draftKey := groupDraftKey(id, thread)
	once := m.onceToken(draftKey, text)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()
		args := map[string]any{"id": id, "updated": updated, "text": text, "queue": true, "once": once}
		if replyTo != "" {
			args["replyTo"] = replyTo
		}
		if thread != "" {
			args["thread"] = thread
		}
		if len(files) > 0 {
			list := make([]map[string]any, 0, len(files))
			for _, f := range files {
				list = append(list, map[string]any{"path": f.Path, "name": f.Name})
			}
			args["files"] = list
		}
		var out json.RawMessage
		err := m.do(ctx, "bots.groupSend", args, &out)
		m.post(func() {
			if err != nil {
				m.GroupErr.Set(groupSendError(err))
				m.setBusy(key, false)
				m.release(key)
				return
			}
			m.GroupErr.Set("")
			m.clearOnce(draftKey, text)
			sig := m.draft(draftKey)
			if strings.TrimSpace(sig.Peek()) == text {
				sig.Set("")
			}
			if m.GroupID.Peek() == id && thread == "" {
			}
			m.loadGroup(id, false)
			if thread != "" {
				m.loadThread(id, thread)
			}
			m.loadThreads(id)
			m.setBusy(key, false)
			m.release(key)
		})
	}()
}

func groupSendError(err error) string {
	msg := kit.ErrorText(err)
	low := strings.ToLower(msg)
	switch {
	case strings.Contains(low, "group changed") || strings.Contains(low, "busy"):
		return i18n.Peek("bots.groupGone")
	case strings.Contains(low, "queue full"):
		return i18n.Peek("bots.queueFull")
	case strings.Contains(low, "not found"):
		return i18n.Peek("bots.quoteMissing")
	default:
		return i18n.Peek("bots.groupSendError") + " " + msg
	}
}

func (m *Model) BoardDone(id, item string, done bool) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := m.do(ctx, "bots.boardDone", map[string]any{"id": id, "item": item, "done": done}, nil)
		m.post(func() {
			if err != nil {
				kit.Toast(m.ctx, "error", kit.ErrorText(err))
				return
			}
			m.loadBoard(id)
		})
	}()
}

func (m *Model) GroupAround(id, ref string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var around GroupAround
		err := m.do(ctx, "bots.groupAround", map[string]any{"id": id, "ref": ref}, &around)
		m.post(func() {
			if err != nil {
				return
			}
		})
	}()
}

func (m *Model) setHandoffSource(s HandoffSource) {
}

func mentionToken(text string) (query string, at int) {
	at = strings.LastIndex(text, "@")
	if at < 0 {
		return "", -1
	}
	if at > 0 {
		prev := text[at-1]
		if prev != ' ' && prev != '\t' && prev != '\n' {
			return "", -1
		}
	}
	tail := text[at+1:]
	if strings.ContainsAny(tail, " \t\n") {
		return "", -1
	}
	return tail, at
}
