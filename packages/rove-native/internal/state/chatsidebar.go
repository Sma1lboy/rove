package state

import (
	"encoding/json"
	"log"
	"os"
	"path/filepath"
)

type chatSidebarFile struct {
	ChatSidebar bool `json:"chatSidebar"`
}

func chatSidebarPath() (string, error) {
	if path := os.Getenv("ROVE_NATIVE_UI_STATE"); path != "" {
		return path + ".chat.json", nil
	}
	dir, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "rove-native", "chat.json"), nil
}

func loadChatSidebar() bool {
	var saved chatSidebarFile
	if path, err := chatSidebarPath(); err == nil {
		if data, err := os.ReadFile(path); err == nil {
			_ = json.Unmarshal(data, &saved)
		}
	}
	return saved.ChatSidebar
}

// SetChatSidebar moves the chat between the main area and the side panel.
func (a *App) SetChatSidebar(on bool) {
	a.ChatSidebar.Set(on)
	if !on && a.RightPanel.Peek() == "chat" {
		a.RightPanel.Set("")
	}
	path, err := chatSidebarPath()
	if err != nil {
		log.Printf("[rove-native] chat sidebar path: %v", err)
		return
	}
	data, _ := json.Marshal(chatSidebarFile{ChatSidebar: on})
	err = os.MkdirAll(filepath.Dir(path), 0o755)
	if err == nil {
		err = os.WriteFile(path, data, 0o644)
	}
	if err != nil {
		log.Printf("[rove-native] chat sidebar save: %v", err)
	}
}
