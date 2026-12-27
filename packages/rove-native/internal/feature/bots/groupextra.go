package bots

import (
	"context"
	"encoding/base64"
	"reflect"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
)

type GroupThreadItem struct {
	Root  string      `json:"root"`
	Quote *GroupQuote `json:"quote"`
	Count int         `json:"count"`
	At    float64     `json:"at"`
}

func poseKey(pose avatar.Pose) string {
	switch pose {
	case avatar.Working:
		return "working"
	case avatar.Waiting:
		return "waiting"
	case avatar.Done:
		return "done"
	case avatar.Failed:
		return "failed"
	case avatar.Asleep:
		return "asleep"
	}
	return "idle"
}

func decodeDataURL(raw string) (ui.ImageSource, bool) {
	i := strings.Index(raw, "base64,")
	if i < 0 || !strings.HasPrefix(raw, "data:image/") {
		return nil, false
	}
	data, err := base64.StdEncoding.DecodeString(raw[i+7:])
	if err != nil {
		return nil, false
	}
	src, err := ui.DecodeImage(data)
	if err != nil {
		return nil, false
	}
	return src, true
}

func (m *Model) avatarImage(taskID, pose string) (ui.ImageSource, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	set := m.images[taskID]
	if set == nil {
		return nil, false
	}
	if pose != "" {
		if src := set[pose]; src != nil {
			return src, true
		}
	}
	if src := set["idle"]; src != nil {
		return src, true
	}
	return nil, false
}

func (m *Model) groupImage(path string) ui.ImageSource {
	m.mu.Lock()
	if src := m.media[path]; src != nil {
		m.mu.Unlock()
		return src
	}
	if m.mediaAsked[path] {
		m.mu.Unlock()
		return nil
	}
	m.mediaAsked[path] = true
	m.mu.Unlock()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Base64 string `json:"base64"`
		}
		if err := m.do(ctx, "attachment.get", map[string]any{"path": path}, &reply); err != nil {
			return
		}
		data, err := base64.StdEncoding.DecodeString(reply.Base64)
		if err != nil {
			return
		}
		src, err := ui.DecodeImage(data)
		if err != nil {
			return
		}
		m.mu.Lock()
		m.media[path] = src
		m.mu.Unlock()
		m.post(func() { m.GroupMediaRev.Update(func(v int) int { return v + 1 }) })
	}()
	return nil
}

func (m *Model) syncTurns() {
	root := m.ThreadRoot.Peek()
	var turns []GroupTurn
	if root != "" {
		turns = append([]GroupTurn(nil), m.ThreadTurns.Peek()...)
	} else {
		for _, t := range m.History.Peek() {
			if t.Thread == "" {
				turns = append(turns, t)
			}
		}
		th := m.Thread.Peek()
		if th.Turn != nil && th.Turn.Thread == "" {
			found := false
			for i := range turns {
				if turns[i].Seq == th.Turn.Seq {
					turns[i] = *th.Turn
					found = true
					break
				}
			}
			if !found && (len(turns) == 0 || turns[len(turns)-1].Seq < th.Turn.Seq) {
				turns = append(turns, *th.Turn)
			}
		}
	}
	if reflect.DeepEqual(m.Turns.Peek(), turns) {
		return
	}
	m.Turns.Set(turns)
}

func (m *Model) CloseThread() {
	if m.ThreadRoot.Peek() == "" {
		return
	}
	m.ThreadRoot.Set("")
	m.ThreadTurns.Set(nil)
	m.syncTurns()
}

func (m *Model) loadThread(id, root string) {
	key := "thread:" + id + ":" + root
	if !m.claim(key) {
		return
	}
	go func() {
		defer m.release(key)
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Turns []GroupTurn `json:"turns"`
		}
		err := m.do(ctx, "bots.groupThreadRead", map[string]any{"id": id, "root": root}, &reply)
		m.post(func() {
			if m.GroupID.Peek() != id || m.ThreadRoot.Peek() != root {
				return
			}
			if err != nil {
				return
			}
			m.ThreadTurns.Set(reply.Turns)
			m.syncTurns()
		})
	}()
}

func (m *Model) loadThreads(id string) {
	if id == "" {
		return
	}
	key := "threads:" + id
	if !m.claim(key) {
		return
	}
	go func() {
		defer m.release(key)
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Threads []GroupThreadItem `json:"threads"`
		}
		err := m.do(ctx, "bots.groupThreads", map[string]any{"id": id}, &reply)
		m.post(func() {
			if m.GroupID.Peek() != id {
				return
			}
			if err == nil {
				m.ThreadList.Set(reply.Threads)
			}
		})
	}()
}
