package newsession

import (
	"errors"
	"fmt"
	"strings"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
)

type unconfirmedError struct{ err error }

func (e *unconfirmedError) Error() string { return e.err.Error() }

func (e *unconfirmedError) Unwrap() error { return e.err }

type validationError string

func (e validationError) Error() string { return string(e) }

type pendingStartError struct {
	ID  string
	Err error
}

func (e *pendingStartError) Error() string { return e.Err.Error() }

func (e *pendingStartError) Unwrap() error { return e.Err }

type outcome struct {
	created   []string
	compared  string
	scheduled bool
}

type shellPlace struct {
	Checkout string
	Repos    []startRepo
	Branch   string
}

func isEngineStartFail(code string) bool {
	switch code {
	case "SESSION_FAILED", "NOT_DELIVERED", "ENGINE_NOT_RUNNING", "ENGINE_LIMIT",
		"ENGINE_ADMISSION_BUSY", "ENGINE_ADMISSION_UNAVAILABLE":
		return true
	}
	return false
}

func (s *session) start(at *time.Time) {
	if s.busyFlag || s.uncertain {
		return
	}
	if len(s.pending.Peek()) > 0 {
		s.afterUpload = true
		s.retryAt = at
		return
	}
	s.retryAt = at
	s.run(at)
}

func (s *session) retry() {
	if s.busyFlag || s.uncertain || !s.retryable.Peek() {
		return
	}
	s.start(s.retryAt)
}

func (s *session) run(at *time.Time) {
	if s.busyFlag || s.uncertain {
		return
	}
	s.busyFlag = true
	s.busy.Set(true)
	s.errMsg.Set("")
	s.blocked.Set(false)
	s.retryable.Set(false)
	s.progress.Set("")
	p := s.snapshotPlan()
	go s.attempt(p, at)
}

func (s *session) attempt(p plan, at *time.Time) {
	out, err := s.submit(p, at)
	if err != nil {
		var pe *pendingStartError
		if errors.As(err, &pe) && pe.ID != "" {
			s.pendingStartID = pe.ID
			s.pendingStartKey = p.planKey
		}
	}
	s.dispatch(func() { s.finish(p, at, out, err) })
}

func (s *session) submit(p plan, at *time.Time) (outcome, error) {
	if p.pendingStartID != "" && at == nil {
		s.setProgress(i18n.Peek("newsession.pendingStarting"))
		if err := s.req("pendingStart.retry", map[string]any{"id": p.pendingStartID}, nil); err != nil {
			return outcome{}, &pendingStartError{ID: p.pendingStartID, Err: err}
		}
		taskID, err := s.waitPending(p.pendingStartID, i18n.Peek("newsession.pendingStarting"))
		if err != nil {
			return outcome{}, &pendingStartError{ID: p.pendingStartID, Err: err}
		}
		return outcome{created: []string{taskID}}, nil
	}
	if p.machine != "" {
		return s.submitRemote(p, at)
	}
	return s.submitLocal(p, at)
}

func (s *session) submitRemote(p plan, at *time.Time) (outcome, error) {
	if !p.remotePick.Set {
		return outcome{}, validationError(i18n.Peek("newsession.needRepo"))
	}
	first := withRefs(strings.TrimSpace(p.prompt), p.attachments)
	if first == "" {
		return outcome{}, validationError(i18n.Peek("newsession.needPrompt"))
	}
	if p.remoteProblem != "" {
		return outcome{}, validationError(p.remoteProblem)
	}
	if p.remoteMissing[p.engineID] && p.engineName != "" {
		return outcome{}, validationError(engineMissingOnText(p.engineName, p.machineName))
	}
	progress := fmt.Sprintf(i18n.Peek("newsession.startingOn"), p.machineName)
	if p.remotePick.Clone {
		progress = cloningOnText(cloneLabel(p.remotePick.Ref), p.machineName)
	}
	s.setProgress(progress)
	baseRef := p.remoteBase
	if p.remotePlain {
		baseRef = ""
	}
	checkout := ""
	if p.remoteHasCheckout && !p.engineThere {
		checkout = p.remoteCheckout
	}
	args := remoteSpawnArgs(p.remotePick, p.machine, p.engineID, first, baseRef, checkout, p.engineThere, p.pins)
	var res spawnReply
	if err := s.resumable("task.spawn", args, &res); err != nil {
		return outcome{}, err
	}
	return s.fromSpawn(res, at, progress)
}

func (s *session) fromSpawn(res spawnReply, at *time.Time, fallback string) (outcome, error) {
	if res.Machine != "" {
		s.notify(fmt.Sprintf(i18n.Peek("newsession.startedOn"), res.Machine), false)
	}
	if len(res.TaskIDs) > 0 {
		return outcome{created: res.TaskIDs, compared: res.GroupID}, nil
	}
	if res.PendingStartID != "" {
		if at != nil {
			return outcome{scheduled: true}, nil
		}
		taskID, err := s.waitPending(res.PendingStartID, fallback)
		if err != nil {
			return outcome{}, &pendingStartError{ID: res.PendingStartID, Err: err}
		}
		return outcome{created: []string{taskID}}, nil
	}
	return outcome{}, &bridge.APIError{Code: "BAD_RESULT", Message: i18n.Peek("newsession.uncertain")}
}

func (s *session) submitLocal(p plan, at *time.Time) (outcome, error) {
	primary := ""
	if len(p.repos) > 0 {
		primary = p.repos[0]
	}
	if primary == "" && !p.ungrouped && len(p.toClones) == 0 {
		return outcome{}, validationError(i18n.Peek("newsession.needRepo"))
	}
	first := withRefs(strings.TrimSpace(p.prompt), p.attachments)
	if first == "" && !p.shellOn {
		return outcome{}, validationError(i18n.Peek("newsession.needPrompt"))
	}
	list := slicesClone(p.repos)
	toClones := slicesClone(p.toClones)
	cloneFirst := p.shellOn || startsInPlace(p.worktree, false, len(p.repos)+len(p.toClones))
	if cloneFirst && !p.sandbox {
		for len(toClones) > 0 {
			url := toClones[0]
			s.setProgress(fmt.Sprintf(i18n.Peek("newsession.cloning"), url))
			path, err := s.cloneRepo(url)
			if err != nil {
				return outcome{}, err
			}
			list = append(list, path)
			toClones = toClones[1:]
			remaining := slicesClone(toClones)
			s.dispatch(func() {
				s.appendRepoSavedAndPicked(path)
				s.toClones.Set(remaining)
			})
		}
	}
	var clones []string
	if !cloneFirst && !p.sandbox {
		clones = slicesClone(p.toClones)
	}
	fresh, err := s.probeAll(list)
	if err != nil {
		return outcome{}, err
	}
	for i, res := range fresh {
		if !res.OK {
			reason := res.Reason
			if reason == "" {
				reason = res.Repo
			}
			if reason == "" {
				reason = list[i]
			}
			return outcome{}, validationError(reason)
		}
	}
	plainNow := false
	for _, res := range fresh {
		if plainGit(res) {
			plainNow = true
		}
	}
	if plainNow && len(fresh)+len(clones) > 1 {
		return outcome{}, validationError(i18n.Peek("newsession.plainMulti"))
	}
	picked := make([]startRepo, len(list))
	for i, path := range list {
		repo := fresh[i].Repo
		if repo == "" {
			repo = path
		}
		picked[i] = startRepo{Repo: repo, BaseRef: p.bases[path]}
	}
	only := (len(list)+len(clones) == 1 && !p.worktree) || plainNow
	checkout := ""
	if only {
		if len(picked) > 0 {
			checkout = picked[0].Repo
		} else if len(clones) > 0 {
			checkout = clones[0]
		}
	}
	if p.sandbox {
		s.setProgress(i18n.Peek("newsession.startingSandbox"))
		res, err := s.spawnInSandbox(p.sandboxRepo, p.remoteBase, p.engineID, first, p.pins)
		if err != nil {
			return outcome{}, err
		}
		return s.fromSpawn(res, at, i18n.Peek("newsession.startingSandbox"))
	}
	if p.shellOn {
		var place *shellPlace
		if !p.ungrouped {
			if checkout != "" {
				place = &shellPlace{Checkout: checkout}
			} else {
				place = &shellPlace{Repos: picked, Branch: p.branchName}
			}
		}
		id, err := s.startShell(place, p.prompt)
		if err != nil {
			return outcome{}, err
		}
		return outcome{created: []string{id}}, nil
	}
	if p.ungrouped {
		id, err := s.startUngrouped(p.engineID, first, p.pins)
		if err != nil {
			return outcome{}, err
		}
		return outcome{created: []string{id}}, nil
	}
	if checkout != "" {
		id, pendingID, err := s.startInCheckout(checkout, p.engineID, p.prompt, first, at, p.pins)
		if err != nil {
			return outcome{}, err
		}
		if pendingID != "" && at == nil {
			s.setProgress(i18n.Peek("newsession.pendingStarting"))
			taskID, err := s.waitPending(pendingID, i18n.Peek("newsession.pendingStarting"))
			if err != nil {
				return outcome{}, &pendingStartError{ID: pendingID, Err: err}
			}
			return outcome{created: []string{taskID}}, nil
		}
		if at != nil || id == "" {
			return outcome{scheduled: at != nil}, nil
		}
		return outcome{created: []string{id}}, nil
	}
	commandFrom := ""
	alone := len(list) == 1 && len(clones) == 0
	placeAuto := p.auto && at == nil && alone && len(p.pickIDs) <= 1 && len(p.attachments) == 0 && commandFrom == ""
	var enginesArg []string
	if at == nil {
		enginesArg = p.pickIDs
	}
	args := spawnArgs(startInput{
		Repos: picked, Branch: p.branchName, Engine: p.engineID, CommandFrom: commandFrom,
		Engines: enginesArg, Prompt: first, At: at, Pins: p.pins, PinsOf: p.pinsOf, Clones: clones,
	})
	if args == nil {
		return outcome{}, validationError(i18n.Peek("newsession.needRepo"))
	}
	if placeAuto {
		args["machine"] = "auto"
	}
	if at == nil && len(clones) == 0 {
		s.beginStarting()
	}
	var res spawnReply
	if err := s.resumable("task.spawn", args, &res); err != nil {
		return outcome{}, err
	}
	return s.fromSpawn(res, at, i18n.Peek("newsession.pendingStarting"))
}
