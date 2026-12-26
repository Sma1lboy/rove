package desktop

import (
	"context"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"

	"rove-native/internal/feature"
	"rove-native/internal/state"
)

var (
	activeMu     sync.Mutex
	activeWin    *mygo.Window
	activeApp    *state.App
	activeReg    *feature.Registry
	pendingClick string
)

func RegisterNotifications(app *state.App, reg *feature.Registry) {
	activeMu.Lock()
	activeApp = app
	activeReg = reg
	activeMu.Unlock()
	app.OnInbox(func(payload state.Payload, tabs map[string][]state.Tab) {
		watchAlerts(app, payload)
		if currentWindow() != nil {
			mygo.App.SetBadgeCount(state.PendingCount(payload, tabs))
		}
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
	if win != nil && app != nil {
		report := func(away bool) func() {
			return func() {
				app.Post(func() {
					reportAttention(app, !away)
					if !away {
						clearAttended()
					}
				})
			}
		}
		win.OnFocus(report(false))
		win.OnBlur(report(true))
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
	app, win := activeApp, activeWin
	activeMu.Unlock()
	if win == nil {
		activeMu.Lock()
		pendingClick = id
		activeMu.Unlock()
		return
	}
	kind, rest, ok := strings.Cut(id, "|")
	value, _, _ := strings.Cut(rest, "|")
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
	if kind == "task" && value != "" {
		app.Post(func() {
			app.Select(value)
			app.Page.Set("")
		})
	}
}

func reportAttention(app *state.App, attended bool) {
	var taskID any
	if id := app.Selected.Peek(); id != "" {
		taskID = id
	}
	args := map[string]any{"taskId": taskID, "attended": attended}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = app.Client.Request(ctx, "ui.viewing", args, nil)
	}()
}

func NextAttention(app *state.App) bool {
	current := app.Selected.Peek()
	row, ok := state.NextAttention(app.Payload.Peek(), app.Tabs.Peek(), current, selectedTab(app, current))
	if !ok {
		return false
	}
	if state.IsRoutineState(row.State) {
		app.PageArg.Set(row.AutomationID)
		app.Page.Set("routines")
		return true
	}
	if row.TaskID != "" {
		openTask(app, row.TaskID, row.TabID)
		return true
	}
	app.Page.Set("inbox")
	return true
}
