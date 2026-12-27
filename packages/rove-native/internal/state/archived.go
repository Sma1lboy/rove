package state

import (
	"context"
	"log"
	"time"

	"rove-native/internal/bridge"
)

// Row is a tracked read of a task's row, archived sessions included.
func (a *App) Row(id string) (bridge.TaskRow, bool) {
	for _, t := range a.Tasks.Get() {
		if t.ID == id {
			return t, true
		}
	}
	return archivedRow(a.Payload.Get().Archived, id)
}

// PeekRow is Row without tracking.
func (a *App) PeekRow(id string) (bridge.TaskRow, bool) {
	for _, t := range a.Tasks.Peek() {
		if t.ID == id {
			return t, true
		}
	}
	return archivedRow(a.Payload.Peek().Archived, id)
}

func archivedRow(tasks []Task, id string) (bridge.TaskRow, bool) {
	for _, t := range tasks {
		if t.ID == id {
			return t.Row(), true
		}
	}
	return bridge.TaskRow{}, false
}

// keepArchived fills in the archived rows a subscribe reply leaves out: it
// carries the ones already held and fetches them again when they changed.
func (a *App) keepArchived(payload *Payload) {
	if payload.Archived != nil {
		a.archivedKey = payload.ArchivedKey
		return
	}
	if payload.ArchivedKey == "" {
		return
	}
	payload.Archived = a.Payload.Peek().Archived
	if payload.ArchivedKey != a.archivedKey {
		go a.fetchArchived()
	}
}

func (a *App) fetchArchived() {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	var reply Payload
	if err := a.request(ctx, "tasks.archived", map[string]any{}, &reply); err != nil {
		log.Printf("[rove-native] tasks.archived: %v", err)
		return
	}
	a.Post(func() {
		next := a.Payload.Peek()
		next.Archived, next.ArchivedKey = reply.Archived, reply.ArchivedKey
		a.archivedKey = reply.ArchivedKey
		a.Payload.Set(next)
	})
}
