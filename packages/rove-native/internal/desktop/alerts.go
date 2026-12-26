package desktop

import (
	"log"
	"slices"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

var (
	toastCtx   *ui.Context
	toastTabs  = map[string]map[string]bool{}
	watch      *alertWatch
	prevByTask map[string]state.Task
)

func AttachToasts(c *ui.Context) {
	toastCtx = c
	app := currentApp()
	if app == nil {
		return
	}
	ui.Watch(func() string { return app.Selected.Get() }, func(id, _ string) { clearAttended() })
}

func currentApp() *state.App {
	activeMu.Lock()
	defer activeMu.Unlock()
	return activeApp
}

func currentWindow() *mygo.Window {
	activeMu.Lock()
	defer activeMu.Unlock()
	return activeWin
}

func WindowVisible() bool {
	win := currentWindow()
	return win != nil && win.IsVisible() && !win.IsMinimized()
}

func attended() bool {
	win := currentWindow()
	return WindowVisible() && win.IsFocused()
}

func isOpen(app *state.App, taskID string) bool {
	activeMu.Lock()
	reg := activeReg
	activeMu.Unlock()
	page := app.Page.Peek()
	return app.Selected.Peek() == taskID && (page == "" || (reg != nil && page == reg.DefaultPage()))
}

func selectedTab(app *state.App, taskID string) string {
	activeMu.Lock()
	reg := activeReg
	activeMu.Unlock()
	if reg == nil || reg.CurrentTab == nil {
		return ""
	}
	return reg.CurrentTab(app, taskID)
}

func openTask(app *state.App, taskID, tabID string) {
	activeMu.Lock()
	reg := activeReg
	activeMu.Unlock()
	app.Select(taskID)
	app.Page.Set("")
	if tabID != "" && reg != nil && reg.SelectTab != nil {
		reg.SelectTab(app, taskID, tabID)
	}
}

func closeToasts(taskID string) {
	for tabID := range toastTabs[taskID] {
		if toastCtx != nil {
			toastCtx.CloseToast(toastID(taskID, tabID))
		}
	}
	delete(toastTabs, taskID)
}

func toastID(taskID, tabID string) string { return "alert:" + taskID + ":" + tabID }

func clearAttended() {
	app := currentApp()
	if app == nil || !attended() {
		return
	}
	if id := app.Selected.Peek(); isOpen(app, id) {
		closeToasts(id)
	}
}

func tabName(tabs []state.Tab, tabID string) string {
	engines := slices.DeleteFunc(slices.Clone(tabs), func(t state.Tab) bool { return t.Kind != "engine" })
	i := slices.IndexFunc(engines, func(t state.Tab) bool { return t.ID == tabID })
	if i < 0 || len(engines) < 2 {
		return ""
	}
	if engines[i].Title != "" {
		return engines[i].Title
	}
	return engines[i].EngineName
}

func showToast(app *state.App, task state.Task, kind, word, tabID string) {
	if toastCtx == nil {
		return
	}
	other := tabID != "" && selectedTab(app, task.ID) != "" && selectedTab(app, task.ID) != tabID
	if isOpen(app, task.ID) && !other {
		return
	}
	title := task.Name()
	if name := tabName(app.Tabs.Peek()[task.ID], tabID); name != "" {
		title += " · " + name
	}
	if toastTabs[task.ID] == nil {
		toastTabs[task.ID] = map[string]bool{}
	}
	toastTabs[task.ID][tabID] = true
	tone := map[string]string{alertDone: "success", alertInput: "question", alertError: "error"}[kind]
	taskID := task.ID
	toastCtx.AddToast(ui.Toast{
		ID: toastID(taskID, tabID), Type: tone, Title: title + " · " + word, Timeout: 4500 * time.Millisecond,
		Action: i18n.Peek("inbox.openTab"), OnAction: func() { openTask(app, taskID, tabID) },
	})
}

func alertWord(a alert, task state.Task) string {
	activity := ""
	switch {
	case a.ask != nil:
		activity = a.ask.State
	case a.kind == alertDone:
		activity = "turn_complete"
	case task.Activity != nil:
		activity = task.Activity.State
	}
	return i18n.Peek(state.InboxBadge(activity, false, false).StateKey)
}

func chatsAsBot(task state.Task) bool { return task.Connector == "bot" || task.Connector == "bot-chat" }

func soleEngineTab(tabs []state.Tab) string {
	id, count := "", 0
	for _, t := range tabs {
		if t.Kind == "engine" {
			id, count = t.ID, count+1
		}
	}
	if count != 1 {
		return ""
	}
	return id
}

func newBotReplies(previous, task state.Task, tabs []state.Tab) []string {
	if task.Connector != "bot" || task.Routine || len(task.TabStatus) < 2 {
		return nil
	}
	var ids []string
	for id, status := range task.TabStatus {
		last, had := previous.TabStatus[id]
		if status.Kind != "unseen" || (had && last.Kind == "unseen" && last.Since >= status.Since) {
			continue
		}
		if tabs != nil && !slices.ContainsFunc(tabs, func(t state.Tab) bool { return t.ID == id && t.Kind == "engine" }) {
			continue
		}
		ids = append(ids, id)
	}
	slices.SortFunc(ids, func(a, b string) int { return int(task.TabStatus[a].Since - task.TabStatus[b].Since) })
	return ids
}

func watchAlerts(app *state.App, payload state.Payload) {
	if !app.Loaded.Peek() {
		return
	}
	if watch == nil {
		watch = newAlertWatch(func(d time.Duration, fn func()) *time.Timer {
			return time.AfterFunc(d, func() { app.Post(fn) })
		})
	}
	prefs := app.Prefs.Peek()
	before := prevByTask
	prevByTask = map[string]state.Task{}
	for _, t := range payload.Tasks {
		if !t.Archived && !t.Deleting {
			prevByTask[t.ID] = t
		}
	}
	for id := range toastTabs {
		if _, ok := prevByTask[id]; !ok {
			closeToasts(id)
		}
	}
	byTab := map[string]bool{}
	if before != nil && prefs.CrossTask && prefs.FinishedAlerts && prefs.Toast {
		for id, task := range prevByTask {
			previous, ok := before[id]
			if !ok || task.Muted {
				continue
			}
			for _, tabID := range newBotReplies(previous, task, app.Tabs.Peek()[id]) {
				byTab[id] = true
				showToast(app, task, alertDone, i18n.Peek("inbox.state.done"), tabID)
			}
		}
	}
	watch.next(payload.Tasks, payload.Attention, func(a alert) {
		prefs := app.Prefs.Peek()
		task, ok := prevByTask[a.taskID]
		if !prefs.CrossTask || !ok {
			return
		}
		if task.Muted {
			if a.kind != alertError {
				return
			}
		} else if !prefs.FinishedAlerts && a.kind == alertDone {
			return
		}
		word := alertWord(a, task)
		if (a.kind == alertError || prefs.Toast) && !(a.kind == alertDone && byTab[a.taskID]) {
			tabID := ""
			switch {
			case a.ask != nil && a.ask.TabID != "":
				tabID = a.ask.TabID
			case chatsAsBot(task):
				tabID = soleEngineTab(app.Tabs.Peek()[task.ID])
			}
			showToast(app, task, a.kind, word, tabID)
		}
		silent := task.DispatcherTaskID != "" && (a.ask == nil || a.ask.State != "decision_needed")
		watching := isOpen(app, task.ID) && attended()
		if watching || !prefs.Sound || silent || task.Muted {
			return
		}
		chime(prefs.SoundVolume)
		if !attended() {
			notify(task, a.kind, word)
		}
	})
}

func notify(task state.Task, kind, body string) {
	options := mygo.NotificationOptions{
		ID: "task|" + task.ID + "|" + kind, Title: "Rove — " + task.Name(), Body: body, Group: task.ID, Silent: true,
	}
	go func() {
		if !mygo.NotificationsSupported() {
			return
		}
		if err := mygo.NewNotification(options).Show(); err != nil {
			log.Printf("[rove-native] notification: %v", err)
		}
	}()
}
