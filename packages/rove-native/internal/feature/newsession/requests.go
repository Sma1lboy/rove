package newsession

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
)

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
			if err != nil && bridge.NotConnected(err) {
				return err
			}
		}
		sendArgs := map[string]any{"taskId": taskID, "prompt": prompt}
		if tabID != "" {
			sendArgs["tabId"] = tabID
		}
		var sent bridge.SendReply
		if err := s.req("tab.send", sendArgs, &sent); err != nil {
			if errors.Is(err, context.DeadlineExceeded) {
				return bridge.ErrLostMidway
			}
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
		if errors.Is(err, context.DeadlineExceeded) {
			return bridge.ErrLostMidway
		}
		var api *bridge.APIError
		if errors.As(err, &api) && (op == "task.spawn" || op == "tab.new") {
			return s.keepFailedStart(api, op, key, args, prompt != "" && !hasAgents, err)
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

// keepFailedStart records the session a refused start left behind, so that a
// retry sends to it instead of opening a second one.
func (s *session) keepFailedStart(api *bridge.APIError, op, key string, args map[string]any, oneTurn bool, err error) error {
	var left struct {
		TaskID  string          `json:"taskId"`
		TabID   string          `json:"tabId"`
		Session string          `json:"session"`
		Failure json.RawMessage `json:"failure"`
	}
	_ = json.Unmarshal(api.Detail, &left)
	asked, _ := args["taskId"].(string)
	id := left.TaskID
	if op == "tab.new" && id != "" && id != asked {
		return &unconfirmedError{err}
	}
	if !oneTurn || !isEngineStartFail(api.Code) {
		if id != "" {
			return &unconfirmedError{err}
		}
		return err
	}
	if op == "tab.new" && id == "" {
		id = asked
	}
	if id == "" {
		return &unconfirmedError{err}
	}
	s.opened[key] = id
	if op == "tab.new" || len(left.Failure) > 0 {
		tab := left.TabID
		if tab == "" {
			_, tab, _ = strings.Cut(left.Session, "::")
		}
		if tab == "" {
			tab = "tab-1"
		}
		s.dead[key] = tab
	}
	return err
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
