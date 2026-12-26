package spaces

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"

	"rove-native/internal/bridge"
	"rove-native/internal/state"
)

var (
	hostsMu sync.Mutex
	hosts   = map[*mygo.Page]*spaceHost{}
)

type pageMsg struct {
	Type    string           `json:"type"`
	Kind    string           `json:"kind"`
	Message string           `json:"message"`
	Writes  []map[string]any `json:"writes"`
	Job     string           `json:"job"`
	Params  map[string]any   `json:"params"`
	Target  string           `json:"target"`
}

type spaceBridge struct{}

func okResult(v any) string {
	data, err := json.Marshal(map[string]any{"ok": true, "result": v})
	if err != nil {
		return `{"ok":false,"error":{"code":"FAILED","message":"cannot encode reply"}}`
	}
	return string(data)
}

func errResult(err error) string {
	code := "FAILED"
	msg := err.Error()
	var api *bridge.APIError
	if errors.As(err, &api) {
		code = api.Code
		if api.Message != "" {
			msg = api.Message
		}
	}
	data, _ := json.Marshal(map[string]any{"ok": false, "error": map[string]any{"code": code, "message": msg}})
	return string(data)
}

type uiResult struct {
	v   any
	err error
}

func onUI(ctx context.Context, app *state.App, fn func() (any, error)) (any, error) {
	ch := make(chan uiResult, 1)
	app.Post(func() {
		v, err := fn()
		ch <- uiResult{v: v, err: err}
	})
	select {
	case r := <-ch:
		return r.v, r.err
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

func (b *spaceBridge) Call(ctx context.Context, payload string) (string, error) {
	page := mygo.CallerPage(ctx)
	hostsMu.Lock()
	host := hosts[page]
	hostsMu.Unlock()
	if host == nil || host.live == nil {
		return errResult(&bridge.APIError{Code: "NOT_CONNECTED", Message: "space page is gone"}), nil
	}
	var msg pageMsg
	if err := json.Unmarshal([]byte(payload), &msg); err != nil {
		return errResult(errors.New("bad space request")), nil
	}
	switch msg.Type {
	case "hello":
		v, err := onUI(ctx, host.app, func() (any, error) {
			host.started = true
			return map[string]any{"start": host.live.startEvent()}, nil
		})
		if err != nil {
			return errResult(err), nil
		}
		return okResult(v), nil
	case "write":
		rev, changes, err := spaceWrite(host.app, host.live.space, msg.Writes)
		if err != nil {
			if isConflict(err) {
				refreshLive(host)
			}
			return errResult(err), nil
		}
		_, err = onUI(ctx, host.app, func() (any, error) {
			host.live.applyChanges(rev, changes)
			host.live.emit(map[string]any{"type": "changes", "rev": rev, "changes": changes})
			host.live.bump()
			return nil, nil
		})
		if err != nil {
			return errResult(err), nil
		}
		return okResult(map[string]any{"changes": changes}), nil
	case "refresh":
		refreshLive(host)
		return okResult(map[string]any{}), nil
	case "run":
		params := msg.Params
		if params == nil {
			params = map[string]any{}
		}
		raw, err := spaceRun(host.app, host.live.space, msg.Job, params, false)
		if err != nil {
			if isConflict(err) {
				refreshLive(host)
			}
			return errResult(err), nil
		}
		var result any
		_ = json.Unmarshal(raw, &result)
		_, err = onUI(ctx, host.app, func() (any, error) {
			var reply struct {
				State    string         `json:"state"`
				Run      *SpaceRun      `json:"run"`
				Job      SpaceJobView   `json:"job"`
				Prompt   string         `json:"prompt"`
				Params   map[string]any `json:"params"`
				MayAllow bool           `json:"mayAllow"`
			}
			if json.Unmarshal(raw, &reply) == nil {
				if reply.Run != nil {
					host.live.addRun(*reply.Run)
				}
				if reply.State == "confirm" {
					host.runConfirm.Set(&runConfirm{Job: reply.Job, Prompt: reply.Prompt, Params: reply.Params, MayAllow: reply.MayAllow})
				} else {
					host.runConfirm.Set(nil)
				}
			}
			return nil, nil
		})
		if err != nil {
			return errResult(err), nil
		}
		return okResult(result), nil
	case "open":
		target := strings.TrimSpace(msg.Target)
		_, err := onUI(ctx, host.app, func() (any, error) {
			if strings.HasPrefix(target, "https://") {
				host.pendingOpen.Set(target)
			} else if target != "" {
				host.app.Selected.Set(target)
				host.app.Page.Set("")
			}
			return nil, nil
		})
		if err != nil {
			return errResult(err), nil
		}
		return okResult(map[string]any{}), nil
	case "event":
		_, err := onUI(ctx, host.app, func() (any, error) {
			host.event(msg.Kind, msg.Message)
			return nil, nil
		})
		if err != nil {
			return errResult(err), nil
		}
		return okResult(map[string]any{}), nil
	}
	return errResult(errors.New("unknown space request")), nil
}

func isConflict(err error) bool {
	var api *bridge.APIError
	return errors.As(err, &api) && api.Code == "SPACE_CONFLICT"
}

func refreshLive(host *spaceHost) {
	raw, err := openSpace(host.app, host.live.space, nil)
	if err != nil {
		return
	}
	host.app.Post(func() {
		host.live.applyOpen(raw)
		if host.started {
			host.live.emit(map[string]any{"type": "rows", "rev": host.live.rev, "rows": host.live.rowList()})
		}
	})
}

func (h *spaceHost) event(kind, message string) {
	switch kind {
	case "loaded":
		if h.reported {
			return
		}
		h.scheduleReport()
	case "error":
		if message == "" {
			message = "script error"
		}
		h.errs = append(h.errs, message)
		if len(h.errs) > 12 {
			h.errs = h.errs[len(h.errs)-12:]
		}
		h.pageErr.Set(message)
		h.scheduleReport()
	}
}

func (h *spaceHost) scheduleReport() {
	if h.timer != nil {
		h.timer.Stop()
	}
	h.timer = time.AfterFunc(700*time.Millisecond, func() {
		h.app.Post(func() {
			h.timer = nil
			if h.reported || h.live.closed {
				return
			}
			h.reported = true
			ok := len(h.errs) == 0
			errs := append([]string(nil), h.errs...)
			if ok {
				h.pageErr.Set("")
			}
			go spaceReport(h.app, h.live.space, h.live.version, ok, errs)
		})
	})
}

func (h *spaceHost) confirmRun() {
	confirm := h.runConfirm.Peek()
	if confirm == nil {
		return
	}
	host := h
	job := confirm.Job.ID
	params := confirm.Params
	go func() {
		raw, err := spaceRun(host.app, host.live.space, job, params, true)
		host.app.Post(func() {
			if err != nil {
				host.pageErr.Set(spaceErrorText(err))
				return
			}
			host.runConfirm.Set(nil)
			var reply struct {
				Run *SpaceRun `json:"run"`
			}
			if json.Unmarshal(raw, &reply) == nil && reply.Run != nil {
				host.live.addRun(*reply.Run)
			}
		})
	}()
}

const spacePreload = `(function(){
  var rt = window.__roveSpaceRuntime;
  if (!rt) { try { rt = window.mygo; } catch (e) {} }
  try { delete window.__roveSpaceRuntime; } catch (e) {}
  try { delete window.mygo; } catch (e) {}
  if (!rt || typeof rt.call !== "function") return;
  var rows = new Map();
  var sessions = [];
  var runs = [];
  var jobs = [];
  var me = { id: "", name: "", role: "owner" };
  var look = { mode: "light", colors: {} };
  var started = false;
  var begin = function(){};
  var ready = new Promise(function(res){ begin = res; });
  var dataSubs = new Set();
  var sessionSubs = new Set();
  var runSubs = new Set();
  var themeSubs = new Set();
  function call(msg) {
    return rt.call("RoveSpace.Call", JSON.stringify(msg)).then(function(text){
      var env = JSON.parse(text);
      if (!env.ok) {
        var err = new Error((env.error && env.error.message) || "space request failed");
        err.code = env.error && env.error.code;
        throw err;
      }
      return env.result;
    });
  }
  function reportError(err) {
    try { call({ type: "event", kind: "error", message: String((err && err.message) || err).slice(0, 500) }).catch(function(){}); } catch (e) {}
  }
  function list(prefix) {
    prefix = prefix || "";
    var out = [];
    rows.forEach(function(row){ if (row.key.indexOf(prefix) === 0) out.push(row); });
    out.sort(function(a, b){ return a.key < b.key ? -1 : a.key > b.key ? 1 : 0; });
    return out;
  }
  function notifyData(keys) {
    dataSubs.forEach(function(sub){
      var hit = true;
      if (sub.prefix && keys && keys.length) {
        hit = false;
        keys.forEach(function(k){ if (k.indexOf(sub.prefix) === 0) hit = true; });
      }
      if (!hit) return;
      try { sub.cb(list(sub.prefix)); } catch (e) { reportError(e); }
    });
  }
  function applyStart(ev) {
    rows = new Map();
    (ev.rows || []).forEach(function(row){ rows.set(row.key, row); });
    sessions = ev.sessions || [];
    runs = ev.runs || [];
    jobs = ev.jobs || [];
    me = ev.me || me;
    look = ev.theme || look;
    wear(look);
    started = true;
    begin();
    notifyData();
    sessionSubs.forEach(function(cb){ try { cb(sessions); } catch (e) { reportError(e); } });
    runSubs.forEach(function(cb){ try { cb(newestRuns()); } catch (e) { reportError(e); } });
    themeSubs.forEach(function(cb){ try { cb(look); } catch (e) { reportError(e); } });
  }
  function wear(theme) {
    try {
      var root = document.documentElement;
      root.style.setProperty("--rove-mode", theme.mode || "light");
      if (theme.colors && theme.colors.paper) root.style.setProperty("--rove-paper", theme.colors.paper);
      if (theme.colors && theme.colors.ink) root.style.setProperty("--rove-ink", theme.colors.ink);
      if (theme.colors && theme.colors.accent) root.style.setProperty("--rove-accent", theme.colors.accent);
      if (theme.colors && theme.colors.inset) root.style.setProperty("--rove-inset", theme.colors.inset);
      if (theme.colors && theme.colors.line) root.style.setProperty("--rove-line", theme.colors.line);
      if (theme.colors && theme.colors.subtle) root.style.setProperty("--rove-subtle", theme.colors.subtle);
    } catch (e) {}
  }
  function newestRuns() {
    return runs.slice().sort(function(a, b){ return (b.at || 0) - (a.at || 0); });
  }
  function deliver(ev) {
    if (!ev) return;
    if (ev.type === "changes") {
      var keys = [];
      (ev.changes || []).forEach(function(ch){
        keys.push(ch.key);
        if (ch.removed) rows.delete(ch.key);
        else rows.set(ch.key, ch);
      });
      notifyData(keys);
    } else if (ev.type === "rows") {
      rows = new Map();
      (ev.rows || []).forEach(function(row){ rows.set(row.key, row); });
      notifyData();
    } else if (ev.type === "sessions") {
      sessions = ev.sessions || [];
      sessionSubs.forEach(function(cb){ try { cb(sessions); } catch (e) { reportError(e); } });
    } else if (ev.type === "run") {
      runs = runs.filter(function(r){ return r.id !== ev.run.id; }).concat([ev.run]);
      runSubs.forEach(function(cb){ try { cb(newestRuns()); } catch (e) { reportError(e); } });
    } else if (ev.type === "theme") {
      look = ev.theme || look;
      wear(look);
      themeSubs.forEach(function(cb){ try { cb(look); } catch (e) { reportError(e); } });
    }
  }
  window.__roveSpaceDeliver = deliver;
  function write(one, ifRev) {
    var w = ifRev === undefined || ifRev === null ? one : Object.assign({}, one, { ifRev: ifRev });
    return call({ type: "write", writes: [w] }).then(function(res){ return (res && res.changes) || []; });
  }
  function delay(ms) { return new Promise(function(res){ setTimeout(res, ms); }); }
  var api = {
    ready: ready,
    get me() { return me; },
    data: {
      get: function(key) { return rows.get(key); },
      list: list,
      set: function(key, value, options) {
        var plain = JSON.parse(JSON.stringify(value === undefined ? null : value));
        return write({ key: key, value: plain }, options && options.ifRev).then(function(changes){
          var found = changes.filter(function(ch){ return ch.key === key; })[0];
          return found || rows.get(key);
        });
      },
      remove: function(key, options) {
        return write({ key: key, remove: true }, options && options.ifRev).then(function(){});
      },
      update: function(key, change) {
        var tries = 0;
        function attempt() {
          var row = rows.get(key);
          var next = change(row ? row.value : undefined);
          return api.data.set(key, next, { ifRev: row ? row.rev : 0 }).catch(function(err){
            tries++;
            if (err && err.code === "SPACE_CONFLICT" && tries < 10) return delay(40 * tries).then(attempt);
            throw err;
          });
        }
        return attempt();
      },
      on: function(prefix, cb) {
        var sub = { prefix: prefix || "", cb: cb };
        dataSubs.add(sub);
        if (started) { try { cb(list(sub.prefix)); } catch (e) { reportError(e); } }
        return function(){ dataSubs.delete(sub); };
      }
    },
    sessions: {
      list: function(){ return sessions; },
      on: function(cb) {
        sessionSubs.add(cb);
        if (started) { try { cb(sessions); } catch (e) { reportError(e); } }
        return function(){ sessionSubs.delete(cb); };
      }
    },
    get jobs() { return jobs; },
    run: function(job, params) { return call({ type: "run", job: job, params: params || {} }); },
    runs: {
      on: function(cb) {
        runSubs.add(cb);
        if (started) { try { cb(newestRuns()); } catch (e) { reportError(e); } }
        return function(){ runSubs.delete(cb); };
      }
    },
    open: function(target) { return call({ type: "open", target: target }); },
    theme: {
      get mode() { return look.mode; },
      get colors() { return look.colors || {}; },
      on: function(cb) {
        themeSubs.add(cb);
        if (started) { try { cb(look); } catch (e) { reportError(e); } }
        return function(){ themeSubs.delete(cb); };
      }
    }
  };
  Object.defineProperty(window, "rove", { value: api, configurable: false });
  call({ type: "hello" }).then(function(res){ if (res && res.start) applyStart(res.start); }).catch(reportError);
  window.addEventListener("error", function(ev){ reportError((ev && ev.message) || "script error"); }, true);
  window.addEventListener("unhandledrejection", function(ev){ reportError((ev && ev.reason) || "unhandled rejection"); });
  window.addEventListener("load", function(){ call({ type: "event", kind: "loaded" }).catch(function(){}); });
})();`
