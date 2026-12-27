package dictation

import (
	"encoding/json"
	"log"
	"os"
	"path/filepath"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

type Device struct {
	Mode string `json:"mode,omitempty"`
	Mic  string `json:"mic,omitempty"`
	Key  uint16 `json:"key,omitempty"`
}

var devices = map[*state.App]*ui.Signal[Device]{}

func Signal(app *state.App) *ui.Signal[Device] {
	if sig := devices[app]; sig != nil {
		return sig
	}
	var saved Device
	if app.StateDir != "" {
		if data, err := os.ReadFile(file(app)); err == nil {
			if json.Unmarshal(data, &saved) != nil {
				saved = Device{}
			}
		}
	}
	sig := ui.NewSignal(saved)
	devices[app] = sig
	return sig
}

func file(app *state.App) string {
	return filepath.Join(app.StateDir, "dictation.json")
}

func Set(app *state.App, next Device) {
	Signal(app).Set(next)
	if app.StateDir == "" {
		return
	}
	data, err := json.Marshal(next)
	if err == nil {
		err = os.MkdirAll(app.StateDir, 0o755)
	}
	tmp := file(app) + ".tmp"
	if err == nil {
		err = os.WriteFile(tmp, data, 0o600)
	}
	if err == nil {
		err = os.Rename(tmp, file(app))
	}
	if err != nil {
		log.Printf("[rove-native] dictation device save: %v", err)
	}
}
