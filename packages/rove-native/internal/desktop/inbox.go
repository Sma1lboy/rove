package desktop

import (
	"log"
	"strings"
	"sync"

	"github.com/egoist/mygo"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

var (
	activeMu     sync.Mutex
	activeWin    *mygo.Window
	activeApp    *state.App
	activeReg    *feature.Registry
	pendingClick string

	seenMu sync.Mutex
	seen   = map[string]bool{}
	primed bool
)

func RegisterNotifications(app *state.App, reg *feature.Registry) {
	activeMu.Lock()
	activeApp = app
	activeReg = reg
	activeMu.Unlock()
	app.OnInbox(func(payload state.Payload, tabs map[string][]state.Tab) {
		handleInbox(app, payload, tabs)
	})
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
	app := activeApp
	activeMu.Unlock()
	if win != nil && app != nil {
		mygo.App.SetBadgeCount(state.PendingCount(app.Payload.Peek(), app.Tabs.Peek()))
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

func attentionKey(row state.Attention) string {
	return row.TaskID + "|" + row.TabID + "|" + row.State + "|" + row.GateID
}

func notificationID(row state.Attention) string {
	if row.TaskID != "" {
		return "task|" + row.TaskID
	}
	return "inbox|" + attentionKey(row)
}

func taskLabel(tasks []state.Task, id string) string {
	for _, task := range tasks {
		if task.ID == id {
			return task.Name()
		}
	}
	return ""
}

func stateLabel(stateName string) string {
	switch stateName {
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

func notifyRow(app *state.App, row state.Attention, tasks []state.Task) {
	activeMu.Lock()
	win := activeWin
	activeMu.Unlock()
	if win == nil {
		return
	}
	selected := app.Selected.Peek()
	focused := win.IsFocused()
	if focused && ((row.TaskID != "" && selected == row.TaskID) || (row.TaskID == "" && app.Page.Peek() == "inbox")) {
		return
	}
	title := taskLabel(tasks, row.TaskID)
	if title == "" {
		title = i18n.T("desktop.notifyInbox")
	}
	id := notificationID(row)
	body := stateLabel(row.State)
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

func alerts(prefs state.Prefs, row state.Attention, tasks []state.Task) bool {
	if !prefs.CrossTask || !prefs.Sound || (!prefs.FinishedAlerts && row.State == "turn_complete") {
		return false
	}
	for _, task := range tasks {
		if task.ID == row.TaskID {
			return !task.Muted && (task.DispatcherTaskID == "" || row.State == "decision_needed")
		}
	}
	return true
}

func handleInbox(app *state.App, payload state.Payload, tabs map[string][]state.Tab) {
	seenMu.Lock()
	defer seenMu.Unlock()
	activeMu.Lock()
	win := activeWin
	activeMu.Unlock()
	nextSeen := make(map[string]bool, len(payload.Attention))
	for _, row := range payload.Attention {
		key := attentionKey(row)
		nextSeen[key] = true
		if primed && !seen[key] && !row.Later && win != nil && alerts(app.Prefs.Peek(), row, payload.Tasks) {
			notifyRow(app, row, payload.Tasks)
		}
	}
	seen = nextSeen
	primed = true
	if win != nil {
		mygo.App.SetBadgeCount(state.PendingCount(payload, tabs))
	}
}

func NextAttention(app *state.App) bool {
	payload := app.Payload.Peek()
	items := state.AvailableAttention(payload, app.Tabs.Peek())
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
