package newsession

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	appstate "rove-native/internal/state"
)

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

func isNotConnected(err error) bool {
	var api *bridge.APIError
	if errors.As(err, &api) {
		return api.Code == "NOT_CONNECTED"
	}
	return errors.Is(err, bridge.ErrNotConnected) || errors.Is(err, bridge.ErrLostMidway)
}

func uncertainOf(err error) bool {
	if errors.Is(err, bridge.ErrLostMidway) {
		return true
	}
	var api *bridge.APIError
	if errors.As(err, &api) {
		switch api.Code {
		case "BAD_RESULT", "PARTIAL_FANOUT":
			return true
		case "NOT_CONNECTED":
			return api.Sent
		}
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
	if p.forkOf != "" {
		return s.submitFork(p, at)
	}
	if p.runAgain != "" {
		return s.submitRunAgain(p, at)
	}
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

func (s *session) submitFork(p plan, at *time.Time) (outcome, error) {
	first := withRefs(strings.TrimSpace(p.prompt), p.attachments)
	if first == "" {
		return outcome{}, validationError(i18n.Peek("newsession.forkNeedsMessage"))
	}
	repo := ""
	if len(p.repos) > 0 {
		repo = p.repos[0]
	}
	base := ""
	if repo != "" {
		base = p.bases[repo]
	}
	sourceBranch := ""
	if row, ok := taskByID(s.app, p.forkOf); ok {
		if repo == "" {
			repo = row.Repo
			base = p.bases[repo]
		}
		sourceBranch = row.Branch
	}
	if base == "" {
		base = sourceBranch
	}
	if base == "" {
		base = "main"
	}
	if repo == "" {
		return outcome{}, validationError(i18n.Peek("newsession.needRepo"))
	}
	args := map[string]any{
		"repo": repo, "source": p.forkOf, "baseBranch": base, "prompt": first,
	}
	if p.engineID != "" {
		args["engine"] = p.engineID
		if p.pins.Model != "" {
			args["model"] = p.pins.Model
		}
		if p.pins.Effort != "" {
			args["effort"] = p.pins.Effort
		}
	}
	if p.count > 1 {
		args["count"] = p.count
	}
	if sourceBranch != "" && base == sourceBranch {
		args["forkFrom"] = p.forkOf
	}
	if at != nil {
		args["scheduleAt"] = at.UTC().Format("2006-01-02T15:04:05.000Z")
		args["schedulePrompt"] = first
	}
	var res spawnReply
	if err := s.resumable("tab.forkTask", args, &res); err != nil {
		return outcome{}, err
	}
	return s.fromSpawn(res, at, i18n.Peek("newsession.starting"))
}

func (s *session) submitRunAgain(p plan, at *time.Time) (outcome, error) {
	brief := p.rerun
	if brief.Prompt == "" || brief.Repo == "" {
		var reply struct {
			Task rerunBrief `json:"task"`
		}
		if err := s.req("task.get", map[string]any{"taskId": p.runAgain, "rerun": true}, &reply); err != nil {
			return outcome{}, err
		}
		brief = reply.Task
	}
	first := withRefs(strings.TrimSpace(p.prompt), p.attachments)
	if first == "" {
		first = brief.Prompt
	}
	if first == "" {
		return outcome{}, validationError(i18n.Peek("newsession.needPrompt"))
	}
	repo := ""
	if len(p.repos) > 0 {
		repo = p.repos[0]
	}
	if repo == "" {
		repo = brief.Repo
	}
	if repo == "" {
		return outcome{}, validationError(i18n.Peek("newsession.needRepo"))
	}
	base := p.bases[repo]
	if base == "" {
		base = brief.BaseRef
	}
	args := map[string]any{"repo": repo, "prompt": first}
	if base != "" {
		args["baseBranch"] = base
	}
	engineID := p.engineID
	if engineID == "" {
		engineID = brief.Engine
	}
	if engineID != "" {
		args["engine"] = engineID
		if p.pins.Model != "" {
			args["model"] = p.pins.Model
		}
		if p.pins.Effort != "" {
			args["effort"] = p.pins.Effort
		}
	}
	if brief.CodeOn != nil {
		args["machine"] = brief.CodeOn.Machine
		if brief.CodeOn.InPlace {
			args["noWorktree"] = true
		}
	} else if brief.Machine != nil && brief.Machine.ID != "" {
		args["machine"] = brief.Machine.ID
		args["engineThere"] = true
		args["sentBefore"] = true
	}
	if at != nil {
		args["scheduleAt"] = at.UTC().Format("2006-01-02T15:04:05.000Z")
		args["schedulePrompt"] = first
	}
	var res spawnReply
	if err := s.resumable("task.spawn", args, &res); err != nil {
		return outcome{}, err
	}
	return s.fromSpawn(res, at, i18n.Peek("newsession.starting"))
}

func (s *session) cloneRepo(url string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Minute)
	defer cancel()
	var reply struct {
		Path string `json:"path"`
	}
	if err := s.request(ctx, "repo.clone", map[string]any{"url": url}, &reply); err != nil {
		return "", err
	}
	if reply.Path == "" {
		return "", errors.New("clone returned no path")
	}
	return reply.Path, nil
}

func (s *session) probeAll(paths []string) ([]probeResult, error) {
	out := make([]probeResult, len(paths))
	errs := make([]error, len(paths))
	var wg sync.WaitGroup
	for i, path := range paths {
		wg.Add(1)
		go func(i int, path string) {
			defer wg.Done()
			ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
			defer cancel()
			errs[i] = s.request(ctx, "repo.probe", map[string]any{"path": path}, &out[i])
		}(i, path)
	}
	wg.Wait()
	for _, err := range errs {
		if err != nil {
			return nil, err
		}
	}
	return out, nil
}

func (s *session) req(op string, args map[string]any, out any) error {
	timeout := 2 * time.Minute
	switch op {
	case "task.spawn", "task.openCheckout", "tab.forkTask":
		timeout = 5 * time.Minute
	case "tab.new":
		timeout = 3 * time.Minute
	case "term.revive":
		timeout = 30 * time.Second
	case "task.openScratch":
		timeout = 30 * time.Second
	case "pendingStart.list", "pendingStart.retry":
		timeout = 15 * time.Second
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	return s.request(ctx, op, args, out)
}

func assignOut(out any, value any) error {
	if out == nil || value == nil {
		return nil
	}
	raw, err := json.Marshal(value)
	if err != nil {
		return nil
	}
	return json.Unmarshal(raw, out)
}

func taskIDFromResult(op string, result any) string {
	if op != "task.openScratch" && op != "task.openCheckout" && op != "tab.new" {
		return ""
	}
	m, ok := result.(map[string]any)
	if !ok {
		return ""
	}
	id, _ := m["taskId"].(string)
	return id
}

func (s *session) resumable(op string, args map[string]any, out any) error {
	target := map[string]any{}
	for k, v := range args {
		if k == "title" || k == "prompt" {
			continue
		}
		target[k] = v
	}
	keyBytes, _ := json.Marshal([]any{op, target})
	key := string(keyBytes)
	prompt, _ := args["prompt"].(string)
	_, hasAgents := args["agents"]
	if taskID := s.opened[key]; taskID != "" {
		if op != "task.spawn" && op != "tab.new" {
			return assignOut(out, map[string]any{"taskId": taskID})
		}
		tabID := s.dead[key]
		if tabID != "" {
			err := s.req("term.revive", map[string]any{
				"taskId": taskID, "tabId": tabID, "restartExited": true,
			}, nil)
			if err != nil && isNotConnected(err) {
				return err
			}
		}
		sendArgs := map[string]any{"taskId": taskID, "prompt": prompt}
		if tabID != "" {
			sendArgs["tabId"] = tabID
		}
		var sent bridge.SendReply
		if err := s.req("tab.send", sendArgs, &sent); err != nil {
			return err
		}
		if !sent.Delivered {
			return &bridge.APIError{Code: "BAD_RESULT", Message: i18n.Peek("newsession.uncertain")}
		}
		if op == "task.spawn" {
			return assignOut(out, map[string]any{"taskIds": []string{taskID}})
		}
		return assignOut(out, sent)
	}
	var raw json.RawMessage
	if err := s.req(op, args, &raw); err != nil {
		var api *bridge.APIError
		if errors.As(err, &api) && op == "tab.new" && prompt != "" && !hasAgents && isEngineStartFail(api.Code) {
			if taskID, ok := args["taskId"].(string); ok && taskID != "" {
				s.opened[key] = taskID
				s.dead[key] = "tab-1"
			}
		}
		return err
	}
	var result any
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &result)
	}
	if id := taskIDFromResult(op, result); id != "" && (op == "task.openScratch" || op == "task.openCheckout") {
		s.opened[key] = id
	}
	return assignOut(out, result)
}

func (s *session) startUngrouped(engine, message string, pins enginePins) (string, error) {
	pick := map[string]any{}
	if engine != "" {
		pick["engine"] = engine
	}
	if pins.Model != "" {
		pick["model"] = pins.Model
	}
	if pins.Effort != "" {
		pick["effort"] = pins.Effort
	}
	openArgs := map[string]any{}
	for k, v := range pick {
		openArgs[k] = v
	}
	if strings.TrimSpace(message) != "" {
		if title := deriveTitleFromPrompt(message); title != "" {
			openArgs["title"] = title
		}
	}
	var opened openTaskReply
	if err := s.resumable("task.openScratch", openArgs, &opened); err != nil {
		return "", err
	}
	if opened.TaskID == "" {
		return "", &bridge.APIError{Code: "BAD_RESULT", Message: i18n.Peek("newsession.uncertain")}
	}
	tabArgs := map[string]any{"taskId": opened.TaskID, "kind": "engine"}
	for k, v := range pick {
		tabArgs[k] = v
	}
	tabArgs["prompt"] = strings.TrimSpace(message)
	if err := s.resumable("tab.new", tabArgs, nil); err != nil {
		return "", err
	}
	return opened.TaskID, nil
}

func (s *session) startInCheckout(repo, engine, prompt, message string, at *time.Time, pins enginePins) (string, string, error) {
	pick := map[string]any{}
	if engine != "" {
		pick["engine"] = engine
	}
	if pins.Model != "" {
		pick["model"] = pins.Model
	}
	if pins.Effort != "" {
		pick["effort"] = pins.Effort
	}
	openArgs := map[string]any{}
	if !isAbsolutePath(repo) {
		openArgs["clones"] = []string{repo}
		if at == nil {
			openArgs["prompt"] = message
		}
	} else {
		openArgs["repo"] = repo
	}
	for k, v := range pick {
		openArgs[k] = v
	}
	if strings.TrimSpace(prompt) != "" {
		if title := deriveTitleFromPrompt(prompt); title != "" {
			openArgs["title"] = title
		}
	}
	if at != nil {
		openArgs["scheduleAt"] = at.UTC().Format("2006-01-02T15:04:05.000Z")
		openArgs["schedulePrompt"] = message
	}
	var opened openTaskReply
	if err := s.resumable("task.openCheckout", openArgs, &opened); err != nil {
		return "", "", err
	}
	if opened.PendingStartID != "" && at == nil {
		return "", opened.PendingStartID, nil
	}
	if at != nil || opened.TaskID == "" {
		return "", opened.PendingStartID, nil
	}
	tabArgs := map[string]any{"taskId": opened.TaskID, "kind": "engine"}
	for k, v := range pick {
		tabArgs[k] = v
	}
	tabArgs["prompt"] = message
	if err := s.resumable("tab.new", tabArgs, nil); err != nil {
		return "", "", err
	}
	return opened.TaskID, "", nil
}

func (s *session) startShell(place *shellPlace, command string) (string, error) {
	line := strings.TrimSpace(command)
	if strings.ContainsAny(line, "\r\n") {
		return "", validationError(i18n.Peek("newsession.shellOneLine"))
	}
	run := map[string]any{}
	if line != "" {
		run["type"] = line
	}
	title := i18n.Peek("newsession.shell")
	if line != "" {
		if derived := deriveTitleFromPrompt(line); derived != "" {
			title = derived
		}
	}
	if place != nil && place.Checkout == "" {
		args := spawnArgs(startInput{Repos: place.Repos, Branch: place.Branch, Engine: "", Prompt: ""})
		if args == nil {
			return "", validationError(i18n.Peek("newsession.needRepo"))
		}
		args["title"] = title
		args["shell"] = true
		for k, v := range run {
			args[k] = v
		}
		var res spawnReply
		if err := s.resumable("task.spawn", args, &res); err != nil {
			return "", err
		}
		if len(res.TaskIDs) == 0 {
			return "", &bridge.APIError{Code: "BAD_RESULT", Message: i18n.Peek("newsession.uncertain")}
		}
		return res.TaskIDs[0], nil
	}
	var opened openTaskReply
	if place == nil {
		if err := s.resumable("task.openScratch", map[string]any{}, &opened); err != nil {
			return "", err
		}
	} else {
		if err := s.resumable("task.openCheckout", map[string]any{"repo": place.Checkout, "title": title}, &opened); err != nil {
			return "", err
		}
	}
	if opened.TaskID == "" {
		return "", &bridge.APIError{Code: "BAD_RESULT", Message: i18n.Peek("newsession.uncertain")}
	}
	tabArgs := map[string]any{"taskId": opened.TaskID, "kind": "shell", "own": true}
	for k, v := range run {
		tabArgs[k] = v
	}
	if err := s.resumable("tab.new", tabArgs, nil); err != nil {
		return "", err
	}
	return opened.TaskID, nil
}

func (s *session) spawnInSandbox(repo, baseRef, engine, prompt string, pins enginePins) (spawnReply, error) {
	args := map[string]any{
		"repo": repo, "sandbox": "e2b", "background": true, "prompt": prompt,
	}
	if baseRef != "" {
		args["baseBranch"] = baseRef
	}
	if engine != "" {
		args["engine"] = engine
	}
	if pins.Model != "" {
		args["model"] = pins.Model
	}
	if pins.Effort != "" {
		args["effort"] = pins.Effort
	}
	var res spawnReply
	err := s.resumable("task.spawn", args, &res)
	return res, err
}

func (s *session) waitPending(id, fallback string) (string, error) {
	errCount := 0
	for i := 0; i < 600; i++ {
		var list pendingList
		err := s.req("pendingStart.list", nil, &list)
		if err == nil {
			errCount = 0
			if taskID := list.Started[id]; taskID != "" {
				return taskID, nil
			}
			entryError := ""
			progress := ""
			for _, st := range list.Starts {
				if st.ID == id {
					entryError = st.Error
					progress = st.Progress
					break
				}
			}
			if entryError != "" {
				return "", errors.New(entryError)
			}
			if progress != "" {
				s.setProgress(progress)
			} else {
				s.setProgress(fallback)
			}
		} else {
			errCount++
			if errCount >= 5 {
				return "", err
			}
		}
		time.Sleep(time.Second)
	}
	return "", context.DeadlineExceeded
}

func (s *session) setProgress(msg string) {
	s.dispatch(func() { s.progress.Set(msg) })
}

func (s *session) appendRepoSavedAndPicked(path string) {
	saved := s.reposSaved.Peek()
	if !slicesContains(saved, path) {
		s.reposSaved.Set(append(slicesClone(saved), path))
	}
	picked := s.repoPicked.Peek()
	if !slicesContains(picked, path) {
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
		if uncertainOf(err) {
			s.uncertain = true
			s.blocked.Set(true)
			s.retryable.Set(false)
			s.errMsg.Set(i18n.Peek("newsession.uncertain"))
			return
		}
		if isNotConnected(err) {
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
	s.opened = map[string]string{}
	s.dead = map[string]string{}
	s.pendingStartID = ""
	s.pendingStartKey = ""
	s.compareOn.Set(false)
	s.compareIDs.Set(nil)
	s.forkOf.Set("")
	s.runAgain.Set("")
	s.runCount.Set(1)
	s.rerun.Set(rerunBrief{})
	s.shellOn.Set(false)
	s.enginePicked.Set("")
	s.setsPicked.Set(map[string]enginePins{})
	s.ungrouped.Set(len(s.repoPicked.Peek()) == 0)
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
