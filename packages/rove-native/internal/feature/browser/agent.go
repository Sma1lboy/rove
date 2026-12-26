package browser

import (
	"context"
	"math"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"

	"github.com/egoist/mygo"
)

func (m *manager) ipcListTabs(ctx context.Context, taskID string) (any, error) {
	return m.uiDo(ctx, func() (any, error) {
		tabs := make([]map[string]any, 0)
		var activeID any
		if taskID != "" {
			sess := m.sessionFor(taskID)
			if sess != nil {
				for _, t := range sess.list() {
					tabs = append(tabs, m.tabInfo(t))
				}
				if a := sess.active.Peek(); a != "" && sess.find(a) != nil {
					activeID = a
				}
			}
		} else {
			for id := range m.persisted.Sessions {
				m.sessionFor(id)
			}
			if app := m.appPtr(); app != nil && app.Selected.Peek() != "" {
				m.sessionFor(app.Selected.Peek())
			}
			ids := make([]string, 0, len(m.sessions))
			for id := range m.sessions {
				ids = append(ids, id)
			}
			sort.Strings(ids)
			for _, id := range ids {
				for _, t := range m.sessions[id].list() {
					tabs = append(tabs, m.tabInfo(t))
				}
			}
			if app := m.appPtr(); app != nil {
				if sess := m.sessions[app.Selected.Peek()]; sess != nil {
					if a := sess.active.Peek(); a != "" && sess.find(a) != nil {
						activeID = a
					}
				}
			}
		}
		return map[string]any{"tabs": tabs, "activeTabId": activeID}, nil
	})
}

type loadPlan struct {
	tab       *tabState
	waiter    chan error
	timeoutMs int
	waiting   bool
}

func (m *manager) ipcNewTab(ctx context.Context, p map[string]any) (any, error) {
	taskID := pStr(p, "taskId")
	raw := pStr(p, "url")
	owner := pOwner(p, "owner")
	if owner == "" {
		owner = ownerAgent
	}
	waitUntil := pWaitUntil(p, "waitUntil")
	if waitUntil == "" {
		waitUntil = "load"
	}
	timeoutMs := clampNavTimeoutMs(pNum(p, "timeoutMs"))
	plan, err := m.uiDo(ctx, func() (any, error) {
		tid := taskID
		if tid == "" {
			if app := m.appPtr(); app != nil {
				tid = app.Selected.Peek()
			}
		}
		if tid == "" {
			return nil, browserErrorf("BAD_FLAG", "tab.new requires --task-id or an active session")
		}
		if raw != "" {
			if normalized, problem := normalizeURL(raw); problem != "" || normalized == "" {
				return nil, urlProblemError(raw, problem)
			}
			if m.window == nil {
				return nil, browserErrorf("BROWSER_UNAVAILABLE", "the browser panel has not been opened in this window yet")
			}
		}
		sess := m.sessionFor(tid)
		t, err := m.newTab(sess, raw, owner, true)
		if err != nil {
			return nil, browserErrorf("BROWSER_ERROR", "%v", err)
		}
		pl := &loadPlan{tab: t, timeoutMs: timeoutMs}
		if raw != "" {
			m.emitAction(t, "nav", raw)
			if waitUntil != "none" {
				kind := "load"
				if waitUntil == "domcontentloaded" {
					kind = "dom"
				}
				pl.waiter = m.addWaiter(t, kind)
			}
			pl.waiting = true
			if err := m.ensureViewMain(t); err != nil {
				m.notifyWaiters(t, "load", err)
				return nil, err
			}
		}
		return pl, nil
	})
	if err != nil {
		return nil, err
	}
	pl := plan.(*loadPlan)
	if pl.waiting {
		if err := waitLoad(ctx, pl.waiter, pl.timeoutMs); err != nil {
			return nil, err
		}
	}
	return m.uiDo(ctx, func() (any, error) { return m.freshInfo(pl.tab), nil })
}

func (m *manager) ipcCloseTab(ctx context.Context, id, taskID string) (any, error) {
	return m.uiDo(ctx, func() (any, error) {
		t, err := m.ipcResolveTab(taskID, id)
		if err != nil {
			return nil, err
		}
		sess := m.sessionFor(t.taskID)
		m.closeTab(sess, t.id)
		return map[string]any{"closed": true, "id": t.id}, nil
	})
}

func (m *manager) ipcFocusTab(ctx context.Context, id, taskID string) (any, error) {
	return m.uiDo(ctx, func() (any, error) {
		t, err := m.ipcResolveTab(taskID, id)
		if err != nil {
			return nil, err
		}
		m.setActive(m.sessionFor(t.taskID), t.id)
		return m.freshInfo(t), nil
	})
}

func (m *manager) ipcHandoff(ctx context.Context, p map[string]any) (any, error) {
	return m.uiDo(ctx, func() (any, error) {
		t, err := m.ipcResolveTab(pStr(p, "taskId"), pStr(p, "id"))
		if err != nil {
			return nil, err
		}
		m.setActive(m.sessionFor(t.taskID), t.id)
		return m.handoff(t, pOwner(p, "owner"), pStr(p, "reason")), nil
	})
}

func (m *manager) ipcNav(ctx context.Context, p map[string]any) (any, error) {
	id := pStr(p, "id")
	taskID := pStr(p, "taskId")
	raw := pStr(p, "url")
	goDir := pStr(p, "go")
	if goDir != "" && goDir != "back" && goDir != "forward" && goDir != "reload" {
		goDir = ""
	}
	if raw == "" && goDir == "" {
		return nil, browserErrorf("BAD_FLAG", "nav requires --url or --go back|forward|reload")
	}
	waitUntil := pWaitUntil(p, "waitUntil")
	if waitUntil == "" {
		waitUntil = "load"
	}
	timeoutMs := clampNavTimeoutMs(pNum(p, "timeoutMs"))
	force := pBool(p, "force")
	plan, err := m.uiDo(ctx, func() (any, error) {
		var t *tabState
		if id == "" && raw != "" && goDir == "" {
			tid := taskID
			if tid == "" {
				if app := m.appPtr(); app != nil {
					tid = app.Selected.Peek()
				}
			}
			var sess *sessionState
			if tid != "" {
				sess = m.sessions[tid]
			}
			if sess == nil && tid != "" {
				if normalized, problem := normalizeURL(raw); problem != "" || normalized == "" {
					return nil, urlProblemError(raw, problem)
				}
				if m.window == nil {
					return nil, browserErrorf("BROWSER_UNAVAILABLE", "the browser panel has not been opened in this window yet")
				}
				sess = m.sessionFor(tid)
			}
			if sess != nil {
				t = sess.activeTab()
			}
			if t != nil && t.cur().URL == "" && t.cur().Owner == ownerHuman {
				m.updateTab(t, func(tv *tabView) {
					tv.Owner = ownerAgent
					tv.HandoffReason = ""
					tv.HandoffAt = 0
				})
			}
			if t == nil {
				if tid == "" {
					return nil, browserErrorf("BAD_FLAG", "nav requires --task-id when no session is selected")
				}
				if normalized, problem := normalizeURL(raw); problem != "" || normalized == "" {
					return nil, urlProblemError(raw, problem)
				}
				created, cerr := m.newTab(sess, raw, ownerAgent, true)
				if cerr != nil {
					return nil, browserErrorf("BROWSER_ERROR", "%v", cerr)
				}
				m.emitAction(created, "nav", raw)
				ch, berr := m.beginLoad(created, raw, waitUntil)
				if berr != nil {
					return nil, berr
				}
				return &loadPlan{tab: created, waiter: ch, timeoutMs: timeoutMs, waiting: ch != nil}, nil
			}
		} else {
			var rerr error
			t, rerr = m.ipcResolveTab(taskID, id)
			if rerr != nil {
				return nil, rerr
			}
		}
		if err := m.checkOwner(t, force); err != nil {
			return nil, err
		}
		m.setActive(m.sessionFor(t.taskID), t.id)
		if goDir != "" {
			m.emitAction(t, "nav", goDir)
			if m.window == nil {
				return nil, browserErrorf("BROWSER_UNAVAILABLE", "the browser panel has not been opened in this window yet")
			}
			if err := m.ensureViewMain(t); err != nil {
				return nil, err
			}
			switch goDir {
			case "back":
				m.goBack(t)
			case "forward":
				m.goForward(t)
			case "reload":
				m.reload(t)
			}
			return &loadPlan{tab: t, timeoutMs: timeoutMs}, nil
		}
		if raw == "" {
			return nil, browserErrorf("BAD_FLAG", "nav requires --url or --go back|forward|reload")
		}
		m.emitAction(t, "nav", raw)
		ch, berr := m.beginLoad(t, raw, waitUntil)
		if berr != nil {
			return nil, berr
		}
		return &loadPlan{tab: t, waiter: ch, timeoutMs: timeoutMs, waiting: ch != nil}, nil
	})
	if err != nil {
		return nil, err
	}
	pl := plan.(*loadPlan)
	if pl.waiting {
		if err := waitLoad(ctx, pl.waiter, pl.timeoutMs); err != nil {
			return nil, err
		}
	}
	return m.uiDo(ctx, func() (any, error) { return m.freshInfo(pl.tab), nil })
}

func (m *manager) ipcSnap(ctx context.Context, p map[string]any) (any, error) {
	opCtx, cancel := context.WithTimeout(ctx, evalOpTimeout)
	defer cancel()
	interactive := pBool(p, "interactive")
	root := pStr(p, "root")
	maxNodes := 0
	if n, ok := pNum(p, "maxNodes"); ok {
		maxNodes = int(math.Round(n))
	}
	prepAny, err := m.uiDo(opCtx, func() (any, error) {
		t, rerr := m.ipcResolveTab(pStr(p, "taskId"), pStr(p, "id"))
		if rerr != nil {
			return nil, rerr
		}
		if err := m.ensureViewMain(t); err != nil {
			return nil, err
		}
		detail := root
		if detail == "" {
			if interactive {
				detail = "interactive"
			} else {
				detail = "page"
			}
		}
		m.emitAction(t, "snap", detail)
		return t, nil
	})
	if err != nil {
		return nil, err
	}
	return m.snapshot(opCtx, prepAny.(*tabState), interactive, root, maxNodes)
}

func (m *manager) ipcEval(ctx context.Context, p map[string]any) (any, error) {
	expr, _ := p["expr"].(string)
	if expr == "" {
		return nil, browserErrorf("BAD_FLAG", "eval requires --expr")
	}
	force := pBool(p, "force")
	opCtx, cancel := context.WithTimeout(ctx, evalOpTimeout)
	defer cancel()
	prepAny, err := m.uiDo(opCtx, func() (any, error) {
		t, rerr := m.ipcResolveTab(pStr(p, "taskId"), pStr(p, "id"))
		if rerr != nil {
			return nil, rerr
		}
		if err := m.checkOwner(t, force); err != nil {
			return nil, err
		}
		if err := m.ensureViewMain(t); err != nil {
			return nil, err
		}
		m.emitAction(t, "eval", clipText(expr, 60))
		return t, nil
	})
	if err != nil {
		return nil, err
	}
	return m.evalInTab(opCtx, prepAny.(*tabState), expr)
}

func (m *manager) ipcFetch(ctx context.Context, p map[string]any) (any, error) {
	raw := pStr(p, "url")
	if raw == "" {
		return nil, browserErrorf("BAD_FLAG", "fetch requires --url")
	}
	headers := map[string]string{}
	if hm, ok := p["headers"].(map[string]any); ok {
		for k, v := range hm {
			if s, ok := v.(string); ok {
				headers[k] = s
			}
		}
	}
	var body *string
	if s, ok := p["body"].(string); ok {
		body = &s
	}
	method := pStr(p, "method")
	prep, err := m.uiDo(ctx, func() (any, error) {
		t, rerr := m.ipcResolveTab(pStr(p, "taskId"), pStr(p, "id"))
		if rerr != nil {
			return nil, rerr
		}
		info := t.cur()
		if _, verr := resolveURLForFetch(raw, info.URL); verr != nil {
			return nil, verr
		}
		if err := m.ensureViewMain(t); err != nil {
			return nil, err
		}
		ua := ""
		if t.view != nil && !t.view.IsDestroyed() {
			uaCtx, uaCancel := context.WithTimeout(context.Background(), 500*time.Millisecond)
			if val, uerr := t.view.Page().EvalContext(uaCtx, "navigator.userAgent"); uerr == nil {
				ua, _ = val.(string)
			}
			uaCancel()
		}
		return map[string]any{
			"id": t.id, "url": info.URL,
			"cookies": m.cookieFunc(), "store": m.cookieStoreFunc(), "ua": ua,
		}, nil
	})
	if err != nil {
		return nil, err
	}
	pr := prep.(map[string]any)
	opCtx, cancel := context.WithTimeout(ctx, evalOpTimeout)
	defer cancel()
	cf := pr["cookies"].(func(string) ([]*http.Cookie, error))
	store, _ := pr["store"].(func(string, []*http.Cookie))
	if ua, _ := pr["ua"].(string); ua != "" {
		if _, ok := headers["User-Agent"]; !ok {
			headers["User-Agent"] = ua
		}
	}
	effMethod := strings.ToUpper(method)
	if effMethod == "" {
		effMethod = "GET"
	}
	if u, uerr := url.Parse(pr["url"].(string)); uerr == nil && u.Scheme != "" && u.Host != "" && effMethod != "GET" && effMethod != "HEAD" {
		if _, ok := headers["Origin"]; !ok {
			headers["Origin"] = u.Scheme + "://" + u.Host
		}
		if _, ok := headers["Referer"]; !ok {
			headers["Referer"] = pr["url"].(string)
		}
	}
	return fetchFromTab(opCtx, pr["id"].(string), pr["url"].(string), raw, method, headers, body, cf, store)
}

func (m *manager) ipcScreenshot(ctx context.Context, p map[string]any) (any, error) {
	opCtx, cancel := context.WithTimeout(ctx, evalOpTimeout)
	defer cancel()
	out := pStr(p, "out")
	if out == "" {
		out = pStr(p, "path")
	}
	var rect map[string]float64
	if rm, ok := p["rect"].(map[string]any); ok {
		x, okx := rm["x"].(float64)
		y, oky := rm["y"].(float64)
		w, okw := rm["width"].(float64)
		h, okh := rm["height"].(float64)
		if okx && oky && okw && okh && !math.IsNaN(x) && !math.IsNaN(y) && !math.IsNaN(w) && !math.IsNaN(h) {
			rect = map[string]float64{
				"x":      math.Max(0, math.Round(x)),
				"y":      math.Max(0, math.Round(y)),
				"width":  math.Max(0, math.Round(w)),
				"height": math.Max(0, math.Round(h)),
			}
		}
	}
	prep, err := m.uiDo(opCtx, func() (any, error) {
		t, rerr := m.ipcResolveTab(pStr(p, "taskId"), pStr(p, "id"))
		if rerr != nil {
			return nil, rerr
		}
		if err := m.ensureViewMain(t); err != nil {
			return nil, err
		}
		detail := out
		if detail == "" {
			detail = "viewport"
		}
		m.emitAction(t, "screenshot", detail)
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
	return m.screenshotView(opCtx, pr["id"].(string), pr["info"].(tabView), view, rect, out)
}
