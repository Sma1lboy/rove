package state

import (
	"context"
	"errors"
	"log"
	"time"

	"rove-native/internal/bridge"
)

var archivedBackoff = []time.Duration{2 * time.Second, 5 * time.Second, 15 * time.Second, time.Minute}

type archivedReply struct {
	ArchivedKey string `json:"archivedKey"`
	Archived    []Task `json:"archived"`
}

func (a *App) FindTask(id string) (bridge.TaskRow, bool) {
	if id == "" {
		return bridge.TaskRow{}, false
	}
	for _, t := range a.Tasks.Get() {
		if t.ID == id {
			return t, true
		}
	}
	return findArchived(a.Payload.Get().Archived, id)
}

func (a *App) PeekTask(id string) (bridge.TaskRow, bool) {
	for _, t := range a.Tasks.Peek() {
		if t.ID == id {
			return t, true
		}
	}
	return findArchived(a.Payload.Peek().Archived, id)
}

func findArchived(rows []Task, id string) (bridge.TaskRow, bool) {
	for i := range rows {
		if rows[i].ID == id {
			return rows[i].Row(), true
		}
	}
	return bridge.TaskRow{}, false
}

func archivedTask(rows []Task, id string) bool {
	if id == "" {
		return false
	}
	for i := range rows {
		if rows[i].ID == id {
			return !rows[i].Deleting
		}
	}
	return false
}

func (a *App) archivedCurrent() bool {
	payload := a.Payload.Peek()
	return payload.ArchivedKey == "" || payload.Archived != nil && a.archivedKey == payload.ArchivedKey
}

func (a *App) carryArchived(payload *Payload) {
	if payload.Archived != nil || payload.ArchivedKey == "" {
		a.archivedKey = payload.ArchivedKey
		return
	}
	payload.Archived = a.Payload.Peek().Archived
	if (payload.Archived == nil || a.archivedKey != payload.ArchivedKey) && !a.archivedBusy {
		a.archivedBusy = true
		go a.fetchArchived(0)
	}
}

func (a *App) fetchArchived(attempt int) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var reply archivedReply
	err := a.request(ctx, "tasks.archived", map[string]any{}, &reply)
	var api *bridge.APIError
	offline := errors.As(err, &api) && api.Code == "NOT_CONNECTED"
	if err != nil && !offline {
		log.Printf("[rove-native] tasks.archived: %v", err)
	}
	a.Post(func() {
		if offline || a.archivedCurrent() {
			a.archivedBusy = false
			return
		}
		payload := a.Payload.Peek()
		if err != nil || reply.ArchivedKey != payload.ArchivedKey {
			a.retryArchived(attempt)
			return
		}
		a.archivedBusy = false
		payload.Archived = reply.Archived
		if payload.Archived == nil {
			payload.Archived = []Task{}
		}
		a.archivedKey = reply.ArchivedKey
		a.Payload.Set(payload)
		rows := a.Tasks.Peek()
		a.reconcileTasks(rows, rows)
		a.notifyPayloadHooks(payload)
	})
}

func (a *App) retryArchived(attempt int) {
	time.AfterFunc(archivedBackoff[min(attempt, len(archivedBackoff)-1)], func() {
		a.Post(func() {
			if !a.IsOpen() || a.archivedCurrent() {
				a.archivedBusy = false
				return
			}
			go a.fetchArchived(attempt + 1)
		})
	})
}
