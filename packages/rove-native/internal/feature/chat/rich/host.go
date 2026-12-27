package rich

import "github.com/egoist/mygo/ui"

// cardHost is the bot a card can talk back to; other sessions have none.
type cardHost struct {
	name string
	// on holds the connectors this bot can send through.
	on *ui.Signal[map[string]bool]
}

func (v *View) host(taskID string) *cardHost {
	name, bot := "", false
	for _, t := range v.env.App.Tasks.Peek() {
		if t.ID == taskID {
			name, bot = t.Title, t.Connector == "bot" || t.Connector == "bot-chat"
		}
	}
	if !bot {
		return nil
	}
	h := v.hosts[taskID]
	if h == nil {
		h = &cardHost{on: ui.NewSignalFunc(map[string]bool{}, nil)}
		v.hosts[taskID] = h
		go v.connected(taskID, h)
	}
	h.name = name
	return h
}

func (v *View) connected(taskID string, h *cardHost) {
	var chats struct {
		Connectors []struct {
			ID        string `json:"id"`
			Connected bool   `json:"connected"`
			BotTaskID string `json:"botTaskId"`
		} `json:"connectors"`
	}
	var github struct {
		Status *struct {
			Account any `json:"account"`
		} `json:"status"`
	}
	var face struct {
		Off []string `json:"off"`
	}
	chatsErr := v.request("connectors.chat", map[string]any{}, &chats)
	githubErr := v.request("github.status", map[string]any{}, &github)
	_ = v.request("bots.avatar", map[string]any{"taskId": taskID}, &face)
	on := map[string]bool{}
	for _, c := range chats.Connectors {
		if c.Connected && c.BotTaskID == taskID {
			on[c.ID] = true
		}
	}
	if github.Status != nil && github.Status.Account != nil && github.Status.Account != "" {
		on["github"] = true
	}
	for _, id := range face.Off {
		delete(on, id)
	}
	v.env.Post(func() {
		h.on.Set(on)
		// Asked again the next time, so a dropped link does not stick.
		if chatsErr != nil || githubErr != nil {
			delete(v.hosts, taskID)
		}
	})
}
