package feature

import (
	"maps"

	"github.com/egoist/mygo/ui"
)

var screenModes = ui.NewSignalFunc(map[string]string{}, maps.Equal)

// SetScreenMode records the permission mode read off an engine's screen, for
// the engines that do not report one. UI thread.
func SetScreenMode(taskID, tabID, mode string) {
	key := taskID + "/" + tabID
	if mode == "" || screenModes.Peek()[key] == mode {
		return
	}
	next := maps.Clone(screenModes.Peek())
	next[key] = mode
	screenModes.Set(next)
}

// ScreenMode is the last mode read for a tab, "" if none was.
func ScreenMode(taskID, tabID string) string { return screenModes.Get()[taskID+"/"+tabID] }
