package sessions

import "rove-native/internal/bridge"

func metaFromTasks(tasks []bridge.TaskRow) map[string]Meta {
	out := make(map[string]Meta, len(tasks))
	for _, t := range tasks {
		m := Meta{Parent: t.ParentTaskID, Connector: t.Connector}
		if t.Activity != nil {
			m.ActivitySince = int64(t.Activity.Since)
		}
		if t.BotSaid != nil && t.BotSaid.Fresh && t.RowStatus != nil && t.RowStatus.Kind == "unseen" {
			m.Unread = true
		}
		out[t.ID] = m
	}
	return out
}
