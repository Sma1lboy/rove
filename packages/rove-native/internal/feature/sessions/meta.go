package sessions

import (
	"context"
	"encoding/json"
	"log"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

type rawTaskMeta struct {
	ID           string `json:"id"`
	ParentTaskID string `json:"parentTaskId"`
	Connector    string `json:"connector"`
	Activity     *struct {
		Since float64 `json:"since"`
	} `json:"activity"`
	BotSaid *struct {
		Fresh bool `json:"fresh"`
	} `json:"botSaid"`
}

type rawTaskList struct {
	Tasks []rawTaskMeta `json:"tasks"`
}

var appMetas sync.Map

func metaFor(app *state.App) map[string]Meta {
	if m, ok := appMetas.Load(app); ok {
		if meta, ok := m.(map[string]Meta); ok {
			return meta
		}
	}
	return nil
}

func watchMeta(app *state.App) *ui.Signal[map[string]Meta] {
	initial := metaFor(app)
	if initial == nil {
		initial = map[string]Meta{}
	}
	sig := ui.NewSignalFunc(initial, mapsEqual)
	apply := func(rows []rawTaskMeta) {
		next := make(map[string]Meta, len(rows))
		for _, row := range rows {
			m := Meta{Parent: row.ParentTaskID, Connector: row.Connector}
			if row.Activity != nil && row.Activity.Since > 0 {
				m.ActivitySince = int64(row.Activity.Since)
			}
			if row.BotSaid != nil {
				m.Unread = row.BotSaid.Fresh
			}
			next[row.ID] = m
		}
		appMetas.Store(app, next)
		app.Post(func() { sig.Set(next) })
	}
	app.Client.On("tasks", func(raw json.RawMessage) {
		var payload rawTaskList
		if json.Unmarshal(raw, &payload) == nil {
			apply(payload.Tasks)
		}
	})
	app.Client.OnOpen(func() {
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			var payload rawTaskList
			if err := app.Client.Request(ctx, "tasks.subscribe", map[string]any{"archived": "later"}, &payload); err != nil {
				log.Printf("[rove-native] sessions tasks.subscribe: %v", err)
				return
			}
			apply(payload.Tasks)
		}()
	})
	return sig
}

func mapsEqual(a, b map[string]Meta) bool {
	if len(a) != len(b) {
		return false
	}
	for k, v := range a {
		if other, ok := b[k]; !ok || other != v {
			return false
		}
	}
	return true
}
