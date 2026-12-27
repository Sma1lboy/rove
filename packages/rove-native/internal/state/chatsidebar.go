package state

import (
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"slices"
)

type chatUIFile struct {
	ChatSidebar bool     `json:"chatSidebar"`
	ChatModes   []string `json:"chatModeTasks,omitempty"`
}

// chatModesKept is rove-web's MODE_KEPT.
const chatModesKept = 200

func chatUIPath() (string, error) {
	if path := os.Getenv("ROVE_NATIVE_UI_STATE"); path != "" {
		return path + ".chat.json", nil
	}
	dir, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "rove-native", "chat.json"), nil
}

func loadChatUI() (saved chatUIFile) {
	if path, err := chatUIPath(); err == nil {
		if data, err := os.ReadFile(path); err == nil {
			_ = json.Unmarshal(data, &saved)
		}
	}
	return saved
}

func (a *App) saveChatUI() {
	path, err := chatUIPath()
	if err != nil {
		log.Printf("[rove-native] chat settings path: %v", err)
		return
	}
	data, _ := json.Marshal(chatUIFile{ChatSidebar: a.ChatSidebar.Peek(), ChatModes: a.ChatModes.Peek()})
	err = os.MkdirAll(filepath.Dir(path), 0o755)
	if err == nil {
		err = os.WriteFile(path, data, 0o644)
	}
	if err != nil {
		log.Printf("[rove-native] chat settings save: %v", err)
	}
}

// SetChatSidebar moves the chat between the main area and the side panel.
func (a *App) SetChatSidebar(on bool) {
	a.ChatSidebar.Set(on)
	if on {
		a.ChatModes.Set(nil)
	} else if a.RightPanel.Peek() == "chat" {
		a.RightPanel.Set("")
	}
	a.saveChatUI()
}

// SetChatMode remembers whether a session shows its chat in the main area.
func (a *App) SetChatMode(taskID string, on bool) {
	modes := slices.DeleteFunc(slices.Clone(a.ChatModes.Peek()), func(id string) bool { return id == taskID })
	if on {
		modes = append(modes, taskID)
		modes = modes[max(0, len(modes)-chatModesKept):]
	}
	a.ChatModes.Set(modes)
	a.saveChatUI()
}
