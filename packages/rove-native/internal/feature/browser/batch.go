package browser

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"time"

	"github.com/egoist/mygo"
)

type batchStepResult struct {
	Index  int    `json:"index"`
	Action string `json:"action"`
	OK     bool   `json:"ok"`
	Value  any    `json:"value,omitempty"`
	Error  string `json:"error,omitempty"`
}

type batchResult struct {
	ID        string            `json:"id"`
	URL       string            `json:"url"`
	Title     string            `json:"title"`
	OK        bool              `json:"ok"`
	Completed int               `json:"completed"`
	Total     int               `json:"total"`
	Results   []batchStepResult `json:"results"`
}

func isMutatingStep(action string) bool {
	switch action {
	case "nav", "click", "fill", "type", "press", "select", "check", "hover", "focus", "scroll", "eval":
		return true
	}
	return false
}

func stepStrings(step map[string]any, key string) string {
	s, _ := step[key].(string)
	return s
}

func stepRefSel(step map[string]any) (string, string) {
	return stepStrings(step, "ref"), stepStrings(step, "selector")
}

func stepDetail(action string, step map[string]any) string {
	switch action {
	case "nav":
		return stepStrings(step, "url")
	case "click", "hover", "focus", "check", "select", "fill", "type":
		if r, s := stepRefSel(step); r != "" {
			return r
		} else if s != "" {
			return s
		}
		return action
	case "press":
		return stepStrings(step, "key")
	case "scroll":
		if r, s := stepRefSel(step); r != "" {
			return r
		} else if s != "" {
			return s
		}
		x, _ := pNum(step, "x")
		y, ok := pNum(step, "y")
		if !ok {
			y = 400
		}
		return fmt.Sprintf("%d,%d", int(x), int(y))
	case "eval":
		return clipText(stepStrings(step, "expr"), 60)
	case "snap":
		if r := stepStrings(step, "root"); r != "" {
			return r
		}
		if pBool(step, "interactive") {
			return "interactive"
		}
		return "page"
	case "screenshot":
		if out := stepStrings(step, "out"); out != "" {
			return out
		}
		return "viewport"
	case "wait":
		if s := stepStrings(step, "selector"); s != "" {
			return s
		}
		if s := stepStrings(step, "text"); s != "" {
			return s
		}
		ms, ok := pNum(step, "ms")
		if !ok {
			ms = 250
		}
		return fmt.Sprintf("%dms", int(ms))
	}
	return action
}

func (m *manager) ipcBatch(ctx context.Context, p map[string]any) (any, error) {
	rawSteps, ok := p["steps"].([]any)
	if !ok {
		return nil, browserErrorf("BAD_FLAG", "batch requires a JSON array of steps")
	}
	force := pBool(p, "force")
	steps := make([]map[string]any, 0, len(rawSteps))
	anyMutating := false
	for i, rs := range rawSteps {
		sm, ok := rs.(map[string]any)
		if !ok {
			return nil, browserErrorf("BAD_FLAG", "batch step %d is not an object", i)
		}
		action := stepStrings(sm, "action")
		if action == "" {
			return nil, browserErrorf("BAD_FLAG", "batch step %d requires an action", i)
		}
		steps = append(steps, sm)
		if isMutatingStep(action) {
			anyMutating = true
		}
	}
	taskID := pStr(p, "taskId")
	id := pStr(p, "id")
	var ref *tabState
	if err := m.uiRun(ctx, func() error {
		t, err := m.ipcResolveTab(taskID, id)
		if err != nil {
			return err
		}
		if anyMutating {
			if err := m.checkOwner(t, force); err != nil {
				return err
			}
		}
		ref = t
		return nil
	}); err != nil {
		return nil, err
	}
	results := make([]batchStepResult, 0, len(steps))
	allOK := true
	for i, step := range steps {
		action := stepStrings(step, "action")
		optional := pBool(step, "optional")
		if isMutatingStep(action) {
			if err := m.uiRun(ctx, func() error { return m.checkOwner(ref, force) }); err != nil {
				return nil, err
			}
		}
		kindDetail := stepDetail(action, step)
		if action != "wait" {
			if err := m.uiRun(ctx, func() error {
				m.emitAction(ref, action, kindDetail)
				return nil
			}); err != nil {
				return nil, err
			}
		}
		val, err := m.runBatchStep(ctx, ref, action, step)
		if err != nil {
			results = append(results, batchStepResult{Index: i, Action: action, OK: false, Error: err.Error()})
			if !optional {
				allOK = false
				break
			}
			continue
		}
		results = append(results, batchStepResult{Index: i, Action: action, OK: true, Value: val})
	}
	final, err := m.uiDo(ctx, func() (any, error) {
		info := ref.cur()
		return batchResult{
			ID: ref.id, URL: info.URL, Title: tabLabel(ref),
			OK: allOK, Completed: countOK(results), Total: len(steps), Results: results,
		}, nil
	})
	if err != nil {
		return nil, err
	}
	return final, nil
}

func countOK(results []batchStepResult) int {
	n := 0
	for _, r := range results {
		if r.OK {
			n++
		}
	}
	return n
}

func (m *manager) runBatchStep(ctx context.Context, t *tabState, action string, step map[string]any) (any, error) {
	switch action {
	case "nav":
		raw := stepStrings(step, "url")
		if raw == "" {
			return nil, browserErrorf("BAD_FLAG", "nav step requires url")
		}
		waitUntil := stepStrings(step, "waitUntil")
		if waitUntil == "" {
			waitUntil = "load"
		}
		plan, err := m.uiDo(ctx, func() (any, error) {
			ch, berr := m.beginLoad(t, raw, waitUntil)
			if berr != nil {
				return nil, berr
			}
			return &loadPlan{tab: t, waiter: ch, timeoutMs: defaultNavTimeoutMs, waiting: ch != nil}, nil
		})
		if err != nil {
			return nil, err
		}
		pl := plan.(*loadPlan)
		if err := waitLoad(ctx, pl.waiter, pl.timeoutMs); err != nil {
			return nil, err
		}
		return m.uiDo(ctx, func() (any, error) {
			info := m.freshInfo(t)
			return map[string]any{"url": info["url"], "title": info["title"]}, nil
		})
	case "click", "hover", "focus", "fill", "type", "press", "select", "check", "scroll":
		return m.runBatchAction(ctx, t, action, step)
	case "wait":
		return m.runWaitStep(ctx, t, step)
	case "eval":
		expr := stepStrings(step, "expr")
		if expr == "" {
			return nil, browserErrorf("BAD_FLAG", "eval step requires expr")
		}
		opCtx, cancel := context.WithTimeout(ctx, evalOpTimeout)
		defer cancel()
		res, err := m.evalInTab(opCtx, t, expr)
		if err != nil {
			return nil, err
		}
		return res["value"], nil
	case "snap":
		opCtx, cancel := context.WithTimeout(ctx, evalOpTimeout)
		defer cancel()
		interactive := pBool(step, "interactive")
		root := stepStrings(step, "root")
		maxNodes := 0
		if n, ok := pNum(step, "maxNodes"); ok {
			maxNodes = int(math.Round(n))
		}
		snap, err := m.snapshot(opCtx, t, interactive, root, maxNodes)
		if err != nil {
			return nil, err
		}
		return snap, nil
	case "screenshot":
		stepCopy := step
		out := stepStrings(stepCopy, "out")
		var rect map[string]float64
		if rm, ok := stepCopy["rect"].(map[string]any); ok {
			x, okx := rm["x"].(float64)
			y, oky := rm["y"].(float64)
			w, okw := rm["width"].(float64)
			h, okh := rm["height"].(float64)
			if okx && oky && okw && okh {
				rect = map[string]float64{"x": math.Max(0, math.Round(x)), "y": math.Max(0, math.Round(y)), "width": math.Max(0, math.Round(w)), "height": math.Max(0, math.Round(h))}
			}
		}
		prep, err := m.uiDo(ctx, func() (any, error) {
			if err := m.ensureViewMain(t); err != nil {
				return nil, err
			}
			return map[string]any{"id": t.id, "info": t.cur(), "view": t.view}, nil
		})
		if err != nil {
			return nil, err
		}
		pr := prep.(map[string]any)
		view, _ := pr["view"].(*mygo.WebView)
		if view == nil {
			return nil, browserErrorf("BROWSER_UNAVAILABLE", "the tab has no live web view")
		}
		shotCtx, shotCancel := context.WithTimeout(ctx, evalOpTimeout)
		defer shotCancel()
		return m.screenshotView(shotCtx, pr["id"].(string), pr["info"].(tabView), view, rect, out)
	}
	return nil, browserErrorf("BAD_FLAG", "unknown batch action %q", action)
}

func (m *manager) runBatchAction(ctx context.Context, t *tabState, action string, step map[string]any) (any, error) {
	ref, sel := stepRefSel(step)
	extra := map[string]any{}
	switch action {
	case "fill":
		extra["value"] = stepStrings(step, "value")
	case "type":
		extra["text"] = stepStrings(step, "text")
	case "press":
		key := stepStrings(step, "key")
		if key == "" {
			return nil, browserErrorf("BAD_FLAG", "press step requires key")
		}
		extra["key"] = key
	case "select":
		extra["value"] = stepStrings(step, "value")
	case "check":
		checked := true
		if v, ok := step["checked"].(bool); ok {
			checked = v
		}
		extra["checked"] = checked
	case "scroll":
		if x, ok := pNum(step, "x"); ok {
			extra["x"] = x
		}
		if y, ok := pNum(step, "y"); ok {
			extra["y"] = y
		}
	}
	prepAny, err := m.uiDo(ctx, func() (any, error) {
		if err := m.ensureViewMain(t); err != nil {
			return nil, err
		}
		expr, berr := buildActionExpr(t, action, ref, sel, extra)
		if berr != nil {
			return nil, berr
		}
		return map[string]any{"view": t.view, "expr": expr}, nil
	})
	if err != nil {
		return nil, err
	}
	prep := prepAny.(map[string]any)
	view, _ := prep["view"].(*mygo.WebView)
	_, err = evalViewExpr(ctx, view, prep["expr"].(string))
	return nil, err
}

func (m *manager) runWaitStep(ctx context.Context, t *tabState, step map[string]any) (any, error) {
	selector := stepStrings(step, "selector")
	text := stepStrings(step, "text")
	timeoutMs := defaultWaitTimeout
	if v, ok := pNum(step, "timeout"); ok {
		timeoutMs = int(math.Round(v))
	}
	if timeoutMs < 100 {
		timeoutMs = 100
	}
	if timeoutMs > maxWaitTimeout {
		timeoutMs = maxWaitTimeout
	}
	if selector == "" && text == "" {
		ms := 250
		if v, ok := pNum(step, "ms"); ok {
			ms = int(math.Round(v))
		}
		if ms < 0 {
			ms = 0
		}
		if ms > maxWaitTimeout {
			ms = maxWaitTimeout
		}
		timer := time.NewTimer(time.Duration(ms) * time.Millisecond)
		defer timer.Stop()
		select {
		case <-timer.C:
			return nil, nil
		case <-ctx.Done():
			return nil, errors.New("wait canceled")
		}
	}
	prep, err := m.uiDo(ctx, func() (any, error) {
		if err := m.ensureViewMain(t); err != nil {
			return nil, err
		}
		return t.view, nil
	})
	if err != nil {
		return nil, err
	}
	view, _ := prep.(*mygo.WebView)
	if view == nil {
		return nil, browserErrorf("BROWSER_UNAVAILABLE", "the tab has no live web view")
	}
	what := selector
	checkExpr := ""
	if selector != "" {
		selJSON, _ := json.Marshal(selector)
		checkExpr = "Boolean(document.querySelector(" + string(selJSON) + "))"
	} else {
		what = text
		textJSON, _ := json.Marshal(text)
		checkExpr = "Boolean(document.body && document.body.innerText.includes(" + string(textJSON) + "))"
	}
	deadline := time.Now().Add(time.Duration(timeoutMs) * time.Millisecond)
	for {
		if view.IsDestroyed() {
			return nil, browserErrorf("BROWSER_ERROR", "tab is closed")
		}
		pollCtx, cancel := context.WithTimeout(ctx, 500*time.Millisecond)
		val, eerr := view.Page().EvalContext(pollCtx, checkExpr)
		cancel()
		if eerr == nil {
			if b, ok := val.(bool); ok && b {
				return nil, nil
			}
		}
		if time.Now().After(deadline) {
			return nil, fmt.Errorf("wait timed out after %dms (%s)", timeoutMs, what)
		}
		remaining := time.Until(deadline)
		wait := 100 * time.Millisecond
		if remaining < wait {
			wait = remaining
		}
		if wait < 0 {
			wait = 0
		}
		timer := time.NewTimer(wait)
		select {
		case <-timer.C:
		case <-ctx.Done():
			timer.Stop()
			return nil, errors.New("wait canceled")
		}
	}
}
