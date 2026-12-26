package desktop

import (
	"context"
	"encoding/json"
	"log"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type AttentionRow struct {
	TaskID string `json:"taskId"`
	TabID  string `json:"tabId"`
	State  string `json:"state"`
	GateID string `json:"gateId"`
	Later  bool   `json:"later"`
}

type attentionPayload struct {
	Tasks     []bridge.TaskRow `json:"tasks"`
	Attention []AttentionRow   `json:"attention"`
}

func PendingCount(attention []AttentionRow, tasks []bridge.TaskRow) int {
	return len(available(attention, tasks))
}

func available(attention []AttentionRow, tasks []bridge.TaskRow) []AttentionRow {
	live := make(map[string]bool, len(tasks))
	for _, task := range tasks {
		if !task.Deleting {
			live[task.ID] = true
		}
	}
	out := make([]AttentionRow, 0, len(attention))
	for _, row := range attention {
		if row.Later {
			continue
		}
		if row.GateID != "" || row.State == "decision_needed" || row.State == "routine_failed" {
			out = append(out, row)
			continue
		}
		if row.TaskID == "" || !live[row.TaskID] {
			continue
		}
		out = append(out, row)
	}
	return out
}

var (
	activeMu     sync.Mutex
	activeWin    *mygo.Window
	activeApp    *state.App
	activeReg    *feature.Registry
	pendingClick string

	latestMu    sync.Mutex
	latestRows  []AttentionRow
	latestTasks []bridge.TaskRow
)

func RegisterNotifications(app *state.App, reg *feature.Registry) {
	activeMu.Lock()
	activeApp = app
	activeReg = reg
	activeMu.Unlock()
	mygo.App.OnNotificationClick(handleNotificationID)
	mygo.App.OnDidBecomeActive(func() { mygo.ClearNotifications() })
}

func SetActiveWindow(win *mygo.Window) {
	activeMu.Lock()
	activeWin = win
	click := pendingClick
	if click != "" && win != nil {
		pendingClick = ""
	}
	activeMu.Unlock()
	latestMu.Lock()
	rows := slices.Clone(latestRows)
	tasks := slices.Clone(latestTasks)
	latestMu.Unlock()
	if win != nil {
		badge := PendingCount(rows, tasks)
		mygo.App.SetBadgeCount(badge)
	}
	if click != "" {
		handleNotificationID(click)
	}
}

func ClearActiveWindow() {
	activeMu.Lock()
	activeWin = nil
	activeMu.Unlock()
}

func handleNotificationID(id string) {
	activeMu.Lock()
	app, reg, win := activeApp, activeReg, activeWin
	activeMu.Unlock()
	if win == nil {
		activeMu.Lock()
		pendingClick = id
		activeMu.Unlock()
		return
	}
	kind, value, ok := strings.Cut(id, "|")
	if !ok {
		return
	}
	win.Show()
	if win.IsMinimized() {
		win.Restore()
	}
	win.Focus()
	mygo.NewNotification(mygo.NotificationOptions{ID: id}).Close()
	if app == nil {
		return
	}
	app.Post(func() {
		switch kind {
		case "task":
			if value != "" {
				app.Select(value)
				app.Page.Set("")
			}
		case "inbox":
			if reg != nil {
				if _, ok := reg.Page("inbox"); ok {
					app.Page.Set("inbox")
				}
			}
		}
	})
}

func rowKey(row AttentionRow) string {
	return row.TaskID + "|" + row.TabID + "|" + row.State + "|" + row.GateID
}

func notificationID(row AttentionRow) string {
	if row.TaskID != "" {
		return "task|" + row.TaskID
	}
	return "inbox|" + rowKey(row)
}

func taskLabel(tasks []bridge.TaskRow, id string) string {
	for _, task := range tasks {
		if task.ID == id {
			return task.Name()
		}
	}
	return ""
}

func stateLabel(state string) string {
	switch state {
	case "permission_needed":
		return i18n.T("desktop.notifyNeedsInput")
	case "turn_complete":
		return i18n.T("desktop.notifyDone")
	case "decision_needed":
		return i18n.T("desktop.notifyDecision")
	case "rate_limited":
		return i18n.T("desktop.notifyRateLimited")
	case "routine_failed":
		return i18n.T("desktop.notifyRoutineFailed")
	case "report_missing":
		return i18n.T("desktop.notifyReportMiss")
	case "restored":
		return i18n.T("desktop.notifyRestored")
	case "dead":
		return i18n.T("desktop.notifyDead")
	default:
		return i18n.T("desktop.notifyError")
	}
}

func notifyRow(app *state.App, row AttentionRow, tasks []bridge.TaskRow) {
	activeMu.Lock()
	win, reg := activeWin, activeReg
	activeMu.Unlock()
	if win == nil {
		return
	}
	selected := app.Selected.Peek()
	focused := win.IsFocused()
	sameTask := row.TaskID != "" && selected == row.TaskID
	gateWatching := row.TaskID == "" && focused && app.Page.Peek() == "inbox"
	if focused && (sameTask || gateWatching) {
		return
	}
	title := taskLabel(tasks, row.TaskID)
	if title == "" {
		title = i18n.T("desktop.notifyInbox")
	}
	id := notificationID(row)
	body := stateLabel(row.State)
	_ = reg
	go func() {
		if !mygo.NotificationsSupported() {
			return
		}
		n := mygo.NewNotification(mygo.NotificationOptions{
			ID:    id,
			Title: title,
			Body:  body,
			Group: row.TaskID,
		})
		if err := n.Show(); err != nil {
			log.Printf("[rove-native] notification: %v", err)
		}
	}()
}

func WatchInbox(app *state.App) (*ui.Signal[[]AttentionRow], func()) {
	sig := ui.NewSignalFunc([]AttentionRow(nil), slices.Equal)
	seen := map[string]bool{}
	primed := false
	apply := func(payload attentionPayload) {
		rows := payload.Attention
		if rows == nil {
			rows = []AttentionRow{}
		}
		tasks := payload.Tasks
		app.Post(func() {
			if len(tasks) == 0 {
				tasks = app.Tasks.Peek()
			}
			nextSeen := make(map[string]bool, len(rows))
			for _, row := range rows {
				key := rowKey(row)
				nextSeen[key] = true
				if primed && !seen[key] && !row.Later {
					notifyRow(app, row, tasks)
				}
			}
			seen = nextSeen
			primed = true
			sig.Set(rows)
			latestMu.Lock()
			latestRows = slices.Clone(rows)
			latestTasks = slices.Clone(tasks)
			latestMu.Unlock()
			if isActiveApp(app) {
				mygo.App.SetBadgeCount(PendingCount(rows, tasks))
			}
		})
	}
	unsub := app.Client.On("tasks", func(raw json.RawMessage) {
		var payload attentionPayload
		if json.Unmarshal(raw, &payload) == nil {
			apply(payload)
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
			apply(payload)
		}()
	}
	app.Client.OnOpen(fetch)
	return sig, unsub
}

func isActiveApp(app *state.App) bool {
	activeMu.Lock()
	defer activeMu.Unlock()
	return activeWindowSetLocked() && activeApp == app
}

func activeWindowSetLocked() bool {
	return activeWin != nil
}

func NextAttention(app *state.App) bool {
	latestMu.Lock()
	rows := slices.Clone(latestRows)
	tasks := slices.Clone(latestTasks)
	latestMu.Unlock()
	items := available(rows, tasks)
	if len(items) == 0 {
		return false
	}
	current := app.Selected.Peek()
	idx := -1
	for i, row := range items {
		if row.TaskID != "" && row.TaskID == current {
			idx = i
			break
		}
	}
	next := items[(idx+1)%len(items)]
	if next.TaskID != "" {
		app.Select(next.TaskID)
		app.Page.Set("")
		return true
	}
	activeMu.Lock()
	reg := activeReg
	activeMu.Unlock()
	if reg != nil {
		if _, ok := reg.Page("inbox"); ok {
			app.Page.Set("inbox")
			return true
		}
	}
	return false
}
