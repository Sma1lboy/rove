package shell

import (
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

const (
	sidebarDefaultWidth float32 = 280
	sidebarMinWidth     float32 = 192
	sidebarMaxWidth     float32 = 1600

	panelDefaultWidth float32 = 388
	panelMinWidth     float32 = 280
	panelMaxWidth     float32 = 720

	splitMinPane float32 = 40
)

type layoutState struct {
	SidebarWidth float32 `json:"sidebarWidth"`
	PanelWidth   float32 `json:"panelWidth"`
	// Folded rather than open, so a file from before this reads as open.
	SidebarFolded bool `json:"sidebarFolded"`
	// The open right panel; expanded is not kept, as in rove-web.
	Panel string `json:"panel,omitempty"`
}

var layoutFile = func() (string, error) {
	if path := os.Getenv("ROVE_NATIVE_UI_STATE"); path != "" {
		return path, nil
	}
	dir, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "rove-native", "ui-layout.json"), nil
}

func loadLayout() layoutState {
	st := layoutState{SidebarWidth: sidebarDefaultWidth, PanelWidth: panelDefaultWidth}
	path, err := layoutFile()
	if err != nil {
		return st
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return st
	}
	var saved layoutState
	if json.Unmarshal(data, &saved) != nil {
		return st
	}
	st.SidebarWidth = clampSidebar(saved.SidebarWidth)
	st.PanelWidth = clampPanel(saved.PanelWidth)
	st.SidebarFolded = saved.SidebarFolded
	st.Panel = saved.Panel
	return st
}

var layoutMu sync.Mutex

func saveLayout(st layoutState) {
	path, err := layoutFile()
	if err != nil {
		log.Printf("[rove-native] layout path: %v", err)
		return
	}
	data, err := json.Marshal(st)
	if err != nil {
		return
	}
	layoutMu.Lock()
	defer layoutMu.Unlock()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		log.Printf("[rove-native] layout dir: %v", err)
		return
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		log.Printf("[rove-native] layout save: %v", err)
		return
	}
	if err := os.Rename(tmp, path); err != nil {
		log.Printf("[rove-native] layout save: %v", err)
	}
}

func clampSidebar(v float32) float32 {
	if v <= 0 {
		return sidebarDefaultWidth
	}
	return min(max(v, sidebarMinWidth), sidebarMaxWidth)
}

func clampPanel(v float32) float32 {
	if v <= 0 {
		return panelDefaultWidth
	}
	return min(max(v, panelMinWidth), panelMaxWidth)
}

func persistLayout(c *ui.Context, app *state.App, sidebarWidth, panelWidth *ui.Signal[float32], folded bool) {
	var pending func()
	save := func() {
		saveLayout(layoutState{SidebarWidth: sidebarWidth.Peek(), PanelWidth: panelWidth.Peek(), SidebarFolded: folded, Panel: app.RightPanel.Peek()})
	}
	schedule := func() {
		if pending != nil {
			pending()
		}
		pending = c.After(250*time.Millisecond, func() {
			pending = nil
			save()
		})
	}
	ui.Watch(sidebarWidth.Get, func(v, prev float32) {
		if prev != 0 && v != prev {
			schedule()
		}
	})
	ui.Watch(panelWidth.Get, func(v, prev float32) {
		if prev != 0 && v != prev {
			schedule()
		}
	})
	ui.Watch(app.RightPanel.Get, func(v, prev string) {
		if v != prev {
			schedule()
		}
	})
	ui.Watch(app.SidebarOpen.Get, func(open, _ bool) {
		// The settings page hides the list itself; only the person's own choice is kept.
		if app.Page.Peek() == "settings" || folded == !open {
			return
		}
		folded = !open
		schedule()
	})
}
