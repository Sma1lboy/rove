package newsession

import (
	"errors"
	"fmt"
	"slices"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	appstate "rove-native/internal/state"
)

func (s *session) setProgress(msg string) {
	s.dispatch(func() { s.progress.Set(msg) })
}

func (s *session) appendRepoSavedAndPicked(path string) {
	saved := s.reposSaved.Peek()
	if !slices.Contains(saved, path) {
		s.reposSaved.Set(append(slicesClone(saved), path))
	}
	picked := s.repoPicked.Peek()
	if !slices.Contains(picked, path) {
		s.repoPicked.Set(append(slicesClone(picked), path))
	}
	s.probeRepos([]string{path})
}

func (s *session) beginStarting() {
	s.dispatch(func() {
		s.starting.Set(true)
		if s.ctx != nil {
			s.startCancel = s.ctx.After(350*time.Millisecond, func() {
				if s.starting.Peek() {
					s.preparing.Set(true)
				}
			})
		}
	})
}

func (s *session) endStarting() {
	if s.startCancel != nil {
		s.startCancel()
		s.startCancel = nil
	}
	s.starting.Set(false)
	s.preparing.Set(false)
}

func firstListed(rows []bridge.TaskRow, ids []string) string {
	for _, id := range ids {
		for _, row := range rows {
			if row.ID == id {
				return id
			}
		}
	}
	return ""
}

func (s *session) beginSelect(ids []string) {
	if len(ids) == 0 {
		return
	}
	if id := firstListed(s.app.Tasks.Peek(), ids); id != "" {
		s.pendingSelect = nil
		s.opening.Set(false)
		s.app.Select(id)
		return
	}
	s.pendingSelect = slicesClone(ids)
	s.opening.Set(true)
	time.AfterFunc(5*time.Second, func() {
		s.app.Post(func() {
			if len(s.pendingSelect) == 0 {
				return
			}
			id := s.pendingSelect[0]
			s.pendingSelect = nil
			s.opening.Set(false)
			s.app.Select(id)
		})
	})
}

func (s *session) finish(p plan, at *time.Time, out outcome, err error) {
	s.busyFlag = false
	s.afterUpload = false
	s.busy.Set(false)
	s.endStarting()
	s.progress.Set("")
	if err != nil {
		var val validationError
		if errors.As(err, &val) {
			s.retryAt = nil
			s.retryable.Set(false)
			s.errMsg.Set(string(val))
			return
		}
		var unconfirmed *unconfirmedError
		if errors.As(err, &unconfirmed) || bridge.Uncertain(err) {
			s.uncertain = true
			s.blocked.Set(true)
			s.retryable.Set(false)
			msg := i18n.Peek("newsession.uncertain")
			if unconfirmed != nil {
				msg = startErrorText(unconfirmed.err) + "\n" + msg
			}
			s.errMsg.Set(msg)
			return
		}
		if bridge.NotConnected(err) {
			if s.app.Conn.Peek().Status == appstate.SignedOut {
				s.errMsg.Set(i18n.Peek("newsession.signedOut"))
			} else {
				s.errMsg.Set(i18n.Peek("newsession.notConnected"))
			}
		} else {
			s.errMsg.Set(startErrorText(err))
		}
		s.retryAt = at
		s.retryable.Set(true)
		return
	}
	s.pendingStartID = ""
	s.pendingStartKey = ""
	if !p.shellOn {
		ids := []string{p.engineID}
		if len(p.pickIDs) > 1 {
			ids = p.pickIDs
		}
		s.rememberEngineSets(ids)
		if !(p.machine != "" && p.engineThere) && len(p.pickIDs) <= 1 {
			s.rememberPreferred(p.engineID)
		}
	}
	if at != nil {
		s.notify(fmt.Sprintf(i18n.Peek("newsession.laterSet"), formatStartsAt(*at, time.Now())), false)
	}
	if len(out.created) > 0 || at != nil || out.scheduled {
		s.prompt.Set("")
		s.attachments.Set(nil)
		s.save()
		s.opened = map[string]string{}
		s.dead = map[string]string{}
	}
	if len(out.created) > 0 {
		s.beginSelect(out.created)
	} else if at != nil || out.scheduled {
		s.app.Page.Set("")
	}
}

func (s *session) clearError() {
	s.retryAt = nil
	s.retryable.Set(false)
	s.errMsg.Set("")
}

func (s *session) forgetGoneTasks() {
	if s.app == nil || s.app.Tasks == nil {
		return
	}
	rows := s.app.Tasks.Peek()
	for key, id := range s.opened {
		if len(rows) > 0 && firstListed(rows, []string{id}) == "" {
			delete(s.opened, key)
			delete(s.dead, key)
		}
	}
}

func (s *session) onShown() {
	if s.busyFlag {
		return
	}
	if s.startCancel != nil {
		s.startCancel()
		s.startCancel = nil
	}
	s.uncertain = false
	s.blocked.Set(false)
	s.retryable.Set(false)
	s.retryAt = nil
	s.errMsg.Set("")
	s.progress.Set("")
	s.starting.Set(false)
	s.preparing.Set(false)
	s.opening.Set(false)
	s.forgetGoneTasks()
	s.afterUpload = false
	s.pendingStartID = ""
	s.pendingStartKey = ""
	s.adoptSel.Set(nil)
	s.seedMachine, s.seedRepo = "", ""
	s.repoPicked.Set(nil)
	s.compareOn.Set(false)
	s.compareIDs.Set(nil)
	s.shellOn.Set(false)
	s.enginePicked.Set("")
	s.setsPicked.Set(map[string]enginePins{})
	s.ungrouped.Set(true)
	s.machine.Set("")
	s.sandbox.Set(false)
	s.engineThere.Set(false)
	s.remotePick.Set(remotePickState{})
	s.remoteBase.Set("")
	s.repoQuery.Set("")
	s.bases.Set(map[string]string{})
	s.toClones.Set(nil)
	s.advanced.Set(s.autoMachine.Peek())
	if s.ctx != nil {
		s.ctx.After(0, func() {
			if s.editor != nil && s.editor.Valid() {
				s.editor.Focus()
			}
		})
	}
}
