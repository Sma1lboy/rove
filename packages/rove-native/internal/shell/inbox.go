package shell

import (
	"context"
	"encoding/json"
	"log"
	"slices"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/state"
)

type attentionRow struct {
	TaskID string `json:"taskId"`
	TabID  string `json:"tabId"`
	State  string `json:"state"`
	GateID string `json:"gateId"`
	Later  bool   `json:"later"`
}

type attentionPayload struct {
	Attention []attentionRow `json:"attention"`
}

func (p *attentionPayload) set(app *state.App, sig *ui.Signal[[]attentionRow]) {
	rows := p.Attention
	if rows == nil {
		rows = []attentionRow{}
	}
	app.Post(func() { sig.Set(rows) })
}

func watchInbox(app *state.App) (*ui.Signal[[]attentionRow], func()) {
	sig := ui.NewSignalFunc([]attentionRow(nil), slices.Equal)
	unsub := app.Client.On("tasks", func(raw json.RawMessage) {
		var payload attentionPayload
		if json.Unmarshal(raw, &payload) == nil {
			payload.set(app, sig)
		}
	})
	fetch := func() {
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			var payload attentionPayload
			if err := app.Client.Request(ctx, "tasks.subscribe", map[string]any{"archived": "later"}, &payload); err != nil {
				log.Printf("[rove-native] inbox subscribe: %v", err)
				return
			}
			payload.set(app, sig)
		}()
	}
	app.Client.OnOpen(fetch)
	return sig, unsub
}

func pendingCount(attention []attentionRow, tasks []bridge.TaskRow) int {
	live := make(map[string]bool, len(tasks))
	for _, task := range tasks {
		if !task.Deleting {
			live[task.ID] = true
		}
	}
	n := 0
	for _, row := range attention {
		if row.Later {
			continue
		}
		if row.GateID != "" || row.State == "decision_needed" || row.State == "routine_failed" {
			n++
			continue
		}
		if row.TaskID == "" || !live[row.TaskID] {
			continue
		}
		if row.State == "report_missing" || row.TabID == "" {
			n++
			continue
		}
		n++
	}
	return n
}
