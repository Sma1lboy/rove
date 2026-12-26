package composer

import (
	"context"
	"errors"
	"runtime"
	"slices"
	"strings"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

func sessionKey(taskID, tabID string) string { return taskID + "::" + tabID }

func (s *composerState) key() string { return sessionKey(s.taskID, s.tabRaw) }

func (s *composerState) tab() string {
	if s.tabRaw == "" {
		return firstTab
	}
	return s.tabRaw
}

func (s *composerState) syncSelection(h feature.ComposerHandle) {
	s.handle = h
	id, tab := h.TaskID(), h.TabID()
	if id == s.taskID && tab == s.tabRaw {
		return
	}
	s.selectSession(id, tab)
}

func (s *composerState) selectSession(id, tabRaw string) {
	s.taskID = id
	s.tabRaw = tabRaw
	s.closeChoice()
	s.trigger = trigger{}
	s.token = ""
	s.dismissed = ""
	s.lastDraft = ""
	s.cursor.Set(0)
	s.open.Set(false)
	s.items.Set(nil)
	s.loading.Set(false)
	s.kind.Set("")
	s.queueSig.Set(nil)
	s.queueErr.Set("")
	s.queueSeq++
	s.engineOpen.Set(false)
	s.engineCursor.Set(0)
	s.contextOpen.Set(false)
	s.modeOpen.Set(false)
	s.modeCursor.Set(0)
	s.contextRun.Add(1)
	s.contextSig.Set(nil)
	s.modeWant.Set("")
	s.modeWantSeq++
	s.liveSig.Set(liveInfo{})
	s.cancelVoiceRecording()
	if s.stopping.Peek() && s.stoppingTask != "" && s.stoppingTask != id {
		s.stoppingTask = ""
		s.stopping.Set(false)
		s.stopSeq++
	}
	s.pendingSig.Set(slices.Clone(s.pending[s.key()]))
	if id == "" {
		s.modelSig.Set(sessionModelInfo{})
		s.subscribeLive("")
		return
	}
	s.modelSig.Set(s.buildModelInfo(id))
	if len(s.engines) == 0 {
		s.fetchEngines()
	}
	s.fetchModel(id)
	s.fetchQueue(id)
	s.fetchContext(id)
	s.subscribeLive(id)
	s.refresh()
	s.lastDraft = s.draftPeek()
}

func (s *composerState) draftPeek() string {
	if s.handle.Draft == nil {
		return ""
	}
	return s.handle.Draft()
}

func (s *composerState) onOpen() {
	s.filesFailed = map[string]bool{}
	s.commandsTaken = map[string]bool{}
	s.fetchVoiceStatus()
	s.retryWaitingUploads()
	id := s.taskID
	if id == "" {
		return
	}
	s.fetchEngines()
	s.fetchModel(id)
	s.fetchQueue(id)
	s.fetchContext(id)
	s.subscribeLive(id)
	s.refresh()
}

func (s *composerState) fetchEngines() {
	if s.enginesBusy || !s.app.IsOpen() {
		return
	}
	s.enginesBusy = true
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Engines []engineInfo `json:"engines"`
		}
		err := s.do(ctx, "engines.list", map[string]any{"all": true}, &reply)
		s.dispatch(func() {
			s.enginesBusy = false
			if err != nil {
				return
			}
			s.engines = reply.Engines
			for i := range s.engines {
				icon := icons.ParseEngineIcon(s.engines[i].Icon)
				s.engines[i].icon = engineIcon{svg: icon.SVG, img: icon.Img}
			}
			if id := s.taskID; id != "" {
				s.modelSig.Set(s.buildModelInfo(id))
			}
		})
	}()
}

func (s *composerState) fetchModel(taskID string) {
	if taskID == "" || !s.app.IsOpen() {
		return
	}
	key, tab := s.key(), s.tab()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply sessionModelReply
		err := s.do(ctx, "session.model", map[string]any{"taskId": taskID, "tabId": tab}, &reply)
		s.dispatch(func() {
			if err != nil || s.key() != key {
				return
			}
			s.modelRaw[key] = reply
			s.modelSig.Set(s.buildModelInfo(taskID))
		})
	}()
}

func (s *composerState) fetchQueue(taskID string) {
	if taskID == "" || !s.app.IsOpen() {
		return
	}
	s.queueSeq++
	seq := s.queueSeq
	tab := s.tab()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var reply struct {
			Items []queueItem `json:"items"`
		}
		err := s.do(ctx, "queue.list", map[string]any{"taskId": taskID}, &reply)
		s.dispatch(func() {
			if seq != s.queueSeq || s.taskID != taskID {
				return
			}
			if err != nil {
				s.queueErr.Set(requestError(err))
				return
			}
			items := make([]queueItem, 0, len(reply.Items))
			for _, item := range reply.Items {
				if item.TabID == "" || item.TabID == tab {
					items = append(items, item)
				}
			}
			s.queueErr.Set("")
			s.queueSig.Set(items)
		})
	}()
}

func taskByID(app *state.App, id string) (bridge.TaskRow, bool) {
	for _, t := range app.Tasks.Get() {
		if t.ID == id {
			return t, true
		}
	}
	return bridge.TaskRow{}, false
}

func taskProtocol(app *state.App, id string) string {
	t, ok := taskByID(app, id)
	if !ok || t.Engine == nil {
		return ""
	}
	if t.Engine.Protocol != "" {
		return t.Engine.Protocol
	}
	return t.Engine.ID
}

func taskRunning(t bridge.TaskRow) bool {
	if t.RowStatus != nil {
		return t.RowStatus.Kind == "running"
	}
	return t.Activity != nil && t.Activity.State == "running"
}

func turnRunning(app *state.App) bool {
	t, ok := app.SelectedTask()
	if !ok {
		return false
	}
	if taskRunning(t) {
		return true
	}
	s := stateOf(app)
	return s.taskID == t.ID && s.liveSig.Get().Working
}

func (sc *composerState) liveWorkingFor(taskID string) bool {
	return sc.taskID == taskID && sc.liveSig.Peek().Working
}

func (sc *composerState) taskLiveRunning(taskID string) bool {
	return taskRunningByID(sc.app, taskID) || sc.liveWorkingFor(taskID)
}

func (sc *composerState) reconcileStopping() {
	if !sc.stopping.Peek() {
		return
	}
	id := sc.stoppingTask
	if id == "" || !sc.taskLiveRunning(id) {
		sc.stoppingTask = ""
		sc.stopping.Set(false)
		sc.stopSeq++
	}
}

func taskRunningByID(app *state.App, id string) bool {
	t, ok := taskByID(app, id)
	return ok && taskRunning(t)
}

func requestError(err error) string {
	if err == nil {
		return ""
	}
	var api *bridge.APIError
	if errors.As(err, &api) {
		if api.Message != "" {
			return api.Message
		}
		return api.Code
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return "timeout"
	}
	return err.Error()
}

func modKey() string {
	if runtime.GOOS == "darwin" {
		return "⌘"
	}
	return "Ctrl"
}

func sendQueueLabel() string {
	return strings.ReplaceAll(i18n.T("composer.sendQueue"), "{key}", modKey())
}
