package browser

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math"
	"net"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/egoist/mygo"
)

const (
	maxIPCLineBytes     = 4 * 1024 * 1024
	defaultNavTimeoutMs = 15_000
	maxNavTimeoutMs     = 30_000
	defaultWaitTimeout  = 10_000
	maxWaitTimeout      = 30_000
	evalOpTimeout       = 30 * time.Second
)

var ipcCodeRe = regexp.MustCompile(`^([A-Z][A-Z0-9_]{2,}):\s*(.*)$`)

type ipcServer struct {
	m         *manager
	path      string
	ln        net.Listener
	fi        os.FileInfo
	ctx       context.Context
	cancel    context.CancelFunc
	wg        sync.WaitGroup
	connMu    sync.Mutex
	conns     map[net.Conn]struct{}
	closeOnce sync.Once
}

type ipcError struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

type ipcResponse struct {
	ID     string    `json:"id"`
	OK     bool      `json:"ok"`
	Result any       `json:"result,omitempty"`
	Error  *ipcError `json:"error,omitempty"`
}

func (m *manager) startIPC() {
	path := strings.TrimSpace(os.Getenv("ROVE_DESKTOP_BROWSER_SOCKET_PATH"))
	if path == "" {
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.ipc != nil || m.ipcTried {
		return
	}
	m.ipcTried = true
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		log.Printf("[rove-native] browser IPC: cannot create socket directory: %v", err)
		return
	}
	lockFile, err := os.OpenFile(path+".lock", os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		log.Printf("[rove-native] browser IPC: cannot open lock file: %v", err)
		return
	}
	defer lockFile.Close()
	if err := syscall.Flock(int(lockFile.Fd()), syscall.LOCK_EX); err != nil {
		log.Printf("[rove-native] browser IPC: cannot lock %s: %v", path, err)
		return
	}
	defer syscall.Flock(int(lockFile.Fd()), syscall.LOCK_UN)
	if fi, err := os.Lstat(path); err == nil {
		if fi.Mode()&os.ModeSocket == 0 {
			log.Printf("[rove-native] browser IPC: %s exists and is not a socket; not listening", path)
			return
		}
		conn, derr := net.DialTimeout("unix", path, 250*time.Millisecond)
		if derr == nil {
			_ = conn.Close()
			log.Printf("[rove-native] browser IPC: %s is already in use; not listening", path)
			return
		}
		if !errors.Is(derr, syscall.ECONNREFUSED) && !os.IsNotExist(derr) {
			log.Printf("[rove-native] browser IPC: cannot probe %s: %v; not listening", path, derr)
			return
		}
		if rerr := os.Remove(path); rerr != nil && !os.IsNotExist(rerr) {
			log.Printf("[rove-native] browser IPC: cannot remove stale socket %s: %v", path, rerr)
			return
		}
	} else if !os.IsNotExist(err) {
		log.Printf("[rove-native] browser IPC: cannot inspect %s: %v", path, err)
		return
	}
	ln, err := net.Listen("unix", path)
	if err != nil {
		log.Printf("[rove-native] browser IPC: cannot listen on %s: %v", path, err)
		return
	}
	if ul, ok := ln.(*net.UnixListener); ok {
		ul.SetUnlinkOnClose(false)
	}
	if err := os.Chmod(path, 0o600); err != nil {
		log.Printf("[rove-native] browser IPC: cannot chmod %s: %v", path, err)
	}
	fi, _ := os.Lstat(path)
	ctx, cancel := context.WithCancel(context.Background())
	s := &ipcServer{
		m:      m,
		path:   path,
		ln:     ln,
		fi:     fi,
		ctx:    ctx,
		cancel: cancel,
		conns:  map[net.Conn]struct{}{},
	}
	m.ipc = s
	log.Printf("[rove-native] browser IPC listening on %s", path)
	s.wg.Add(1)
	go s.acceptLoop()
}

func (s *ipcServer) acceptLoop() {
	defer s.wg.Done()
	for {
		conn, err := s.ln.Accept()
		if err != nil {
			if s.ctx.Err() != nil {
				return
			}
			log.Printf("[rove-native] browser IPC accept: %v", err)
			return
		}
		s.connMu.Lock()
		s.conns[conn] = struct{}{}
		s.connMu.Unlock()
		s.wg.Add(1)
		go func() {
			defer s.wg.Done()
			defer func() {
				s.connMu.Lock()
				delete(s.conns, conn)
				s.connMu.Unlock()
				_ = conn.Close()
			}()
			s.serveConn(conn)
		}()
	}
}

func (s *ipcServer) serveConn(conn net.Conn) {
	scanner := bufio.NewScanner(conn)
	scanner.Buffer(make([]byte, 64*1024), maxIPCLineBytes+1)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		resp := s.handleLine(s.ctx, line)
		data, err := json.Marshal(resp)
		if err != nil {
			data, _ = json.Marshal(ipcResponse{ID: resp.ID, OK: false, Error: &ipcError{Code: "BROWSER_ERROR", Message: err.Error()}})
		}
		if _, err := conn.Write(append(data, '\n')); err != nil {
			return
		}
	}
	if err := scanner.Err(); err != nil && strings.Contains(err.Error(), "token too long") {
		data, _ := json.Marshal(ipcResponse{ID: "0", OK: false, Error: &ipcError{Code: "BAD_REQUEST", Message: "message exceeds size limit"}})
		_, _ = conn.Write(append(data, '\n'))
	}
}

func (s *ipcServer) handleLine(ctx context.Context, line string) ipcResponse {
	var data map[string]json.RawMessage
	if err := json.Unmarshal([]byte(line), &data); err != nil {
		return errorResponse("0", err)
	}
	var id, method string
	if err := json.Unmarshal(data["id"], &id); err != nil || id == "" {
		return errorResponse("0", errors.New("BAD_REQUEST: request requires string id and method"))
	}
	if err := json.Unmarshal(data["method"], &method); err != nil || method == "" {
		return errorResponse(id, errors.New("BAD_REQUEST: request requires string id and method"))
	}
	params := map[string]any{}
	if raw, ok := data["params"]; ok && len(raw) > 0 && string(raw) != "null" {
		if err := json.Unmarshal(raw, &params); err != nil {
			return errorResponse(id, errors.New("BAD_REQUEST: params must be an object"))
		}
	}
	result, err := s.dispatch(ctx, method, params)
	if err != nil {
		return errorResponse(id, err)
	}
	return ipcResponse{ID: id, OK: true, Result: result}
}

func errorResponse(id string, err error) ipcResponse {
	var be *browserErr
	if errors.As(err, &be) {
		return ipcResponse{ID: id, OK: false, Error: &ipcError{Code: be.code, Message: be.msg}}
	}
	raw := err.Error()
	if m := ipcCodeRe.FindStringSubmatch(raw); m != nil {
		return ipcResponse{ID: id, OK: false, Error: &ipcError{Code: m[1], Message: m[2]}}
	}
	return ipcResponse{ID: id, OK: false, Error: &ipcError{Code: "BROWSER_ERROR", Message: raw}}
}

func (s *ipcServer) close() {
	s.closeOnce.Do(func() {
		s.cancel()
		_ = s.ln.Close()
		s.connMu.Lock()
		for c := range s.conns {
			_ = c.Close()
		}
		s.connMu.Unlock()
		if s.fi != nil {
			if cur, err := os.Lstat(s.path); err == nil && os.SameFile(s.fi, cur) {
				_ = os.Remove(s.path)
			}
		}
	})
}

func pStr(p map[string]any, key string) string {
	if v, ok := p[key].(string); ok && v != "" {
		return v
	}
	return ""
}

func pBool(p map[string]any, key string) bool {
	if v, ok := p[key].(bool); ok {
		return v
	}
	return false
}

func pNum(p map[string]any, key string) (float64, bool) {
	if v, ok := p[key].(float64); ok && !math.IsNaN(v) && !math.IsInf(v, 0) {
		return v, true
	}
	return 0, false
}

func pOwner(p map[string]any, key string) string {
	switch pStr(p, key) {
	case ownerHuman:
		return ownerHuman
	case ownerAgent:
		return ownerAgent
	}
	return ""
}

func pWaitUntil(p map[string]any, key string) string {
	switch pStr(p, key) {
	case "load", "domcontentloaded", "none":
		return pStr(p, key)
	}
	return ""
}

func clampNavTimeoutMs(v float64, ok bool) int {
	if !ok {
		return defaultNavTimeoutMs
	}
	ms := int(math.Round(v))
	if ms < 500 {
		ms = 500
	}
	if ms > maxNavTimeoutMs {
		ms = maxNavTimeoutMs
	}
	return ms
}

func (m *manager) runOnUI(fn func()) {
	if m.onMain != nil {
		m.onMain(fn)
		return
	}
	m.mu.Lock()
	app := m.app
	ctx := m.ctx
	hasLoop := m.hasLoop
	m.mu.Unlock()
	if app != nil && ctx != nil {
		app.Post(fn)
		return
	}
	if app != nil && !hasLoop {
		fn()
		return
	}
	mygo.RunOnMain(fn)
}

type uiCallResult struct {
	val any
	err error
}

func (m *manager) uiDo(ctx context.Context, fn func() (any, error)) (any, error) {
	ch := make(chan uiCallResult, 1)
	m.runOnUI(func() {
		v, err := fn()
		ch <- uiCallResult{v, err}
	})
	select {
	case r := <-ch:
		return r.val, r.err
	case <-ctx.Done():
		return nil, browserErrorf("BROWSER_TIMEOUT", "browser UI did not respond: %v", ctx.Err())
	}
}

func (m *manager) uiRun(ctx context.Context, fn func() error) error {
	_, err := m.uiDo(ctx, func() (any, error) { return nil, fn() })
	return err
}

func urlProblemError(raw, problem string) error {
	if problem == "self" {
		return errors.New("cannot open Rove's own bridge origin inside the embedded browser")
	}
	return fmt.Errorf("invalid URL: %s", raw)
}

func (m *manager) ipcResolveTab(taskID, id string) (*tabState, error) {
	if id != "" {
		if t := m.findTab(taskID, id); t != nil {
			return t, nil
		}
		return nil, browserErrorf("TAB_NOT_FOUND", "browser tab %q not found", id)
	}
	if taskID != "" {
		if sess := m.sessionFor(taskID); sess != nil {
			if t := sess.activeTab(); t != nil {
				return t, nil
			}
		}
		return nil, browserErrorf("TAB_NOT_FOUND", "no browser tab is open for task %q — open one with `rove api web nav <url>`", taskID)
	}
	if sess := m.managerActiveSession(); sess != nil {
		if t := sess.activeTab(); t != nil {
			return t, nil
		}
	}
	return nil, browserErrorf("TAB_NOT_FOUND", "no browser tab is open — open one with `rove api web tab new --url <url>`")
}

func (m *manager) freshInfo(t *tabState) map[string]any {
	if t.cur().Title == "" && t.view != nil && !t.view.IsDestroyed() {
		ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
		if val, err := t.view.Page().EvalContext(ctx, "document.title"); err == nil {
			if s, ok := val.(string); ok && strings.TrimSpace(s) != "" {
				m.updateTab(t, func(tv *tabView) { tv.Title = strings.TrimSpace(s) })
			}
		}
		cancel()
	}
	return m.tabInfo(t)
}

func (m *manager) tabInfo(t *tabState) map[string]any {
	v := t.cur()
	active := false
	if sess := m.sessions[t.taskID]; sess != nil {
		active = sess.active.Peek() == t.id
	}
	visible := active
	if app := m.appPtr(); app != nil && app.Selected.Peek() != t.taskID {
		visible = false
	}
	info := map[string]any{
		"id":           t.id,
		"url":          v.URL,
		"title":        tabLabel(t),
		"loading":      v.Loading,
		"canGoBack":    v.CanBack,
		"canGoForward": v.CanForward,
		"visible":      visible,
		"active":       active,
		"owner":        v.Owner,
	}
	if t.taskID != "" {
		info["taskId"] = t.taskID
	}
	if v.HandoffReason != "" {
		info["handoffReason"] = v.HandoffReason
	}
	if v.HandoffAt != 0 {
		info["handoffAt"] = v.HandoffAt
	}
	return info
}

func (m *manager) checkOwner(t *tabState, force bool) error {
	if t == nil {
		return browserErrorf("TAB_NOT_FOUND", "no browser tab")
	}
	if !force && t.cur().Owner == ownerHuman {
		return ownerError(t.id)
	}
	return nil
}

func (m *manager) beginLoad(t *tabState, raw, waitUntil string) (chan error, error) {
	normalized, problem := normalizeURL(raw)
	if problem != "" || normalized == "" {
		return nil, urlProblemError(raw, problem)
	}
	if m.window == nil {
		return nil, browserErrorf("BROWSER_UNAVAILABLE", "the browser panel has not been opened in this window yet")
	}
	var ch chan error
	if waitUntil != "none" {
		kind := "load"
		if waitUntil == "domcontentloaded" {
			kind = "dom"
		}
		ch = m.addWaiter(t, kind)
	}
	m.loadURL(t, normalized)
	return ch, nil
}

func waitLoad(ctx context.Context, ch chan error, timeoutMs int) error {
	if ch == nil {
		return nil
	}
	timer := time.NewTimer(time.Duration(timeoutMs) * time.Millisecond)
	defer timer.Stop()
	select {
	case err := <-ch:
		if err != nil {
			var be *browserErr
			if errors.As(err, &be) {
				return be
			}
			return err
		}
		return nil
	case <-timer.C:
		return fmt.Errorf("navigation timed out after %dms", timeoutMs)
	case <-ctx.Done():
		return errors.New("request canceled")
	}
}

func (s *ipcServer) dispatch(ctx context.Context, method string, p map[string]any) (any, error) {
	m := s.m
	switch method {
	case "tab.list":
		return m.ipcListTabs(ctx, pStr(p, "taskId"))
	case "tab.new":
		return m.ipcNewTab(ctx, p)
	case "tab.close":
		return m.ipcCloseTab(ctx, pStr(p, "id"), pStr(p, "taskId"))
	case "tab.focus":
		return m.ipcFocusTab(ctx, pStr(p, "id"), pStr(p, "taskId"))
	case "tab.handoff", "handoff":
		return m.ipcHandoff(ctx, p)
	case "nav":
		return m.ipcNav(ctx, p)
	case "snap":
		return m.ipcSnap(ctx, p)
	case "eval":
		return m.ipcEval(ctx, p)
	case "batch":
		return m.ipcBatch(ctx, p)
	case "fetch":
		return m.ipcFetch(ctx, p)
	case "screenshot", "capture":
		return m.ipcScreenshot(ctx, p)
	}
	return nil, browserErrorf("UNKNOWN_METHOD", "unsupported browser IPC method %q", method)
}
