package shell

import (
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/desktop"
	"rove-native/internal/state"
)

type attentionRow = desktop.AttentionRow

func watchInbox(app *state.App) (*ui.Signal[[]attentionRow], func()) {
	return desktop.WatchInbox(app)
}

func pendingCount(attention []attentionRow, tasks []bridge.TaskRow) int {
	return desktop.PendingCount(attention, tasks)
}
