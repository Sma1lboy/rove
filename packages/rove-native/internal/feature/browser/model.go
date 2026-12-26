package browser

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

const (
	maxTabs        = 12
	browserSession = "rove-browser"
	ownerHuman     = "human"
	ownerAgent     = "agent"
)

type tabView struct {
	URL              string
	Title            string
	Loading          bool
	CanBack          bool
	CanForward       bool
	Error            string
	ErrorCode        int
	Problem          string
	Owner            string
	HandoffReason    string
	HandoffAt        float64
	HandoffDismissed bool
	DevToolsOpen     bool
	Action           string
	ActionAt         float64
	Annotating       bool
	AnnotateBusy     bool
	AnnotateTool     string
	AnnotateCount    int
	Picking          bool
	PickBusy         bool
}

func tabViewEqual(a, b tabView) bool { return a == b }

type permRequest struct {
	Origin string
	Perms  []string
}

func permEqual(a, b permRequest) bool {
	return a.Origin == b.Origin && slices.Equal(a.Perms, b.Perms)
}

type tabState struct {
	id        string
	taskID    string
	state     *ui.Signal[tabView]
	addr      *ui.Signal[string]
	perm      *ui.Signal[permRequest]
	viewSig   *ui.Signal[*mygo.WebView]
	view      *mygo.WebView
	loaded    string
	committed string
	editing   bool
	dismissA  float64
	waiters   []navWaiter
	refs      map[string]int
}

type navWaiter struct {
	kind string
	ch   chan error
}

func (t *tabState) cur() tabView { return t.state.Peek() }

type sessionState struct {
	id         string
	tabs       *ui.Signal[[]*tabState]
	active     *ui.Signal[string]
	next       int
	recent     []string
	ports      *ui.Signal[[]pagePort]
	portsAt    time.Time
	portsBusy  bool
	portsTimer *time.Timer
}

func (s *sessionState) list() []*tabState { return s.tabs.Peek() }

func (s *sessionState) find(id string) *tabState {
	for _, t := range s.list() {
		if t.id == id {
			return t
		}
	}
	return nil
}

func (s *sessionState) activeTab() *tabState {
	return s.find(s.active.Peek())
}

type persistedTab struct {
	ID            string  `json:"id"`
	URL           string  `json:"url"`
	Title         string  `json:"title"`
	Owner         string  `json:"owner"`
	HandoffReason string  `json:"handoffReason,omitempty"`
	HandoffAt     float64 `json:"handoffAt,omitempty"`
}

type persistedSession struct {
	Tabs   []persistedTab `json:"tabs"`
	Active string         `json:"active"`
	Next   int            `json:"next"`
}

type persistedState struct {
	Sessions map[string]persistedSession `json:"sessions"`
}

type manager struct {
	app         *state.App
	mu          sync.Mutex
	sessions    map[string]*sessionState
	persisted   persistedState
	path        string
	ctx         *ui.Context
	window      *mygo.Window
	webSession  *mygo.Session
	winHooked   bool
	toastFn     func(msg string, isErr bool)
	permissions map[string]map[string]bool
	ipc         *ipcServer
	ipcTried    bool
	hasLoop     bool
	onMain      func(func())
	cookieSrc   func(rawURL string) ([]*http.Cookie, error)
}

var (
	managersMu sync.Mutex
	managers   = map[*state.App]*manager{}
	pending    *manager
)

func newManager(app *state.App) *manager {
	path, err := browserStatePath()
	if err != nil {
		path = ""
		log.Printf("[rove-native] browser state path: %v", err)
	}
	return &manager{
		app:         app,
		sessions:    map[string]*sessionState{},
		persisted:   loadPersisted(path),
		path:        path,
		permissions: map[string]map[string]bool{},
	}
}

func managerFor(app *state.App) *manager {
	managersMu.Lock()
	defer managersMu.Unlock()
	if m := managers[app]; m != nil {
		return m
	}
	if pending != nil && pending.app == nil {
		m := pending
		pending = nil
		m.mu.Lock()
		m.app = app
		m.mu.Unlock()
		setBridgeOriginURL(app.BridgeURL)
		managers[app] = m
		return m
	}
	m := newManager(app)
	setBridgeOriginURL(app.BridgeURL)
	managers[app] = m
	return m
}

func (m *manager) appPtr() *state.App {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.app
}

func browserStatePath() (string, error) {
	if p := strings.TrimSpace(os.Getenv("ROVE_NATIVE_BROWSER_STATE")); p != "" {
		return p, nil
	}
	if p := strings.TrimSpace(os.Getenv("ROVE_NATIVE_UI_STATE")); p != "" {
		return filepath.Join(filepath.Dir(p), "browser-tabs.json"), nil
	}
	dir, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "rove-native", "browser-tabs.json"), nil
}

func loadPersisted(path string) persistedState {
	st := persistedState{Sessions: map[string]persistedSession{}}
	if path == "" {
		return st
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return st
	}
	if json.Unmarshal(data, &st) != nil || st.Sessions == nil {
		return persistedState{Sessions: map[string]persistedSession{}}
	}
	return st
}

func (m *manager) save() {
	if m.path == "" {
		return
	}
	out := persistedState{Sessions: map[string]persistedSession{}}
	for id, sess := range m.sessions {
		ps := persistedSession{Active: sess.active.Peek(), Next: sess.next}
		for _, t := range sess.list() {
			v := t.cur()
			ps.Tabs = append(ps.Tabs, persistedTab{
				ID: t.id, URL: v.URL, Title: v.Title, Owner: v.Owner,
				HandoffReason: v.HandoffReason, HandoffAt: v.HandoffAt,
			})
		}
		out.Sessions[id] = ps
	}
	data, err := json.Marshal(out)
	if err != nil {
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := os.MkdirAll(filepath.Dir(m.path), 0o755); err != nil {
		log.Printf("[rove-native] browser state dir: %v", err)
		return
	}
	tmp := m.path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		log.Printf("[rove-native] browser state save: %v", err)
		return
	}
	if err := os.Rename(tmp, m.path); err != nil {
		log.Printf("[rove-native] browser state rename: %v", err)
	}
}

func (m *manager) sessionFor(taskID string) *sessionState {
	if taskID == "" {
		return nil
	}
	if s := m.sessions[taskID]; s != nil {
		return s
	}
	ps := m.persisted.Sessions[taskID]
	restored := make([]*tabState, 0, len(ps.Tabs))
	seen := map[string]bool{}
	next := 0
	for _, pt := range ps.Tabs {
		if len(restored) >= maxTabs || pt.ID == "" || seen[pt.ID] {
			continue
		}
		seen[pt.ID] = true
		owner := pt.Owner
		if owner != ownerHuman && owner != ownerAgent {
			owner = ownerHuman
		}
		t := m.makeTab(taskID, pt.ID, pt.URL, pt.Title, owner)
		if pt.HandoffReason != "" {
			st := t.cur()
			st.HandoffReason = pt.HandoffReason
			st.HandoffAt = pt.HandoffAt
			t.state.Set(st)
		}
		restored = append(restored, t)
		if n := tabNum(pt.ID); n > next {
			next = n
		}
	}
	if len(restored) == 0 {
		t := m.makeTab(taskID, "t1", "", "", ownerHuman)
		restored = append(restored, t)
		next = 1
	}
	next++
	if ps.Next > next {
		next = ps.Next
	}
	active := ps.Active
	found := false
	for _, t := range restored {
		if t.id == active {
			found = true
			break
		}
	}
	if !found {
		active = restored[0].id
	}
	s := &sessionState{
		id:     taskID,
		tabs:   ui.NewSignalFunc(restored, slices.Equal),
		active: ui.NewSignal(active),
		next:   next,
		recent: []string{active},
		ports:  ui.NewSignalFunc([]pagePort(nil), slices.Equal),
	}
	m.sessions[taskID] = s
	return s
}

func tabNum(id string) int {
	if !strings.HasPrefix(id, "t") {
		return 0
	}
	n := 0
	for _, r := range id[1:] {
		if r < '0' || r > '9' {
			return 0
		}
		n = n*10 + int(r-'0')
	}
	return n
}

func (m *manager) makeTab(taskID, id, rawURL, title, owner string) *tabState {
	url := rawURL
	if url != "" {
		if normalized, problem := normalizeURL(url); problem == "" && normalized != "" {
			url = normalized
		}
	}
	if owner == "" {
		owner = ownerHuman
	}
	t := &tabState{
		id:        id,
		taskID:    taskID,
		state:     ui.NewSignalFunc(tabView{URL: url, Title: title, Owner: owner}, tabViewEqual),
		addr:      ui.NewSignal(url),
		perm:      ui.NewSignalFunc(permRequest{}, permEqual),
		viewSig:   ui.NewSignal[*mygo.WebView](nil),
		committed: url,
	}
	return t
}

func (m *manager) newTab(sess *sessionState, rawURL, owner string, selectTab bool) (*tabState, error) {
	if sess == nil {
		return nil, errors.New("no session")
	}
	url := ""
	if strings.TrimSpace(rawURL) != "" {
		normalized, problem := normalizeURL(rawURL)
		if problem != "" || normalized == "" {
			return nil, fmt.Errorf("%s", normalizeProblem(problem))
		}
		url = normalized
	}
	if owner != ownerAgent {
		owner = ownerHuman
	}
	if len(sess.list()) >= maxTabs {
		m.trimTabs(sess)
	}
	if sess.next < 1 {
		sess.next = 1
	}
	var id string
	for {
		id = fmt.Sprintf("t%d", sess.next)
		sess.next++
		if sess.find(id) == nil {
			break
		}
	}
	t := m.makeTab(sess.id, id, url, "", owner)
	tabs := append(slices.Clone(sess.list()), t)
	sess.tabs.Set(tabs)
	sess.recent = append(sess.recent, id)
	if selectTab || sess.active.Peek() == "" {
		sess.active.Set(id)
	}
	m.save()
	return t, nil
}

func (m *manager) trimTabs(sess *sessionState) {
	tabs := sess.list()
	if len(tabs) < maxTabs {
		return
	}
	active := sess.active.Peek()
	victim := tabs[0]
	best := -1
	for _, t := range tabs {
		if t.id == active {
			continue
		}
		rank := slices.Index(sess.recent, t.id)
		if rank < 0 {
			rank = -1
		}
		if best == -1 || rank < best {
			best = rank
			victim = t
		}
	}
	m.destroyTab(sess, victim)
}

func (m *manager) updateTab(t *tabState, fn func(*tabView)) {
	old := t.state.Peek()
	next := old
	fn(&next)
	if next == old {
		return
	}
	t.state.Set(next)
	if next.URL != old.URL && !t.editing {
		t.addr.Set(next.URL)
	}
	if next.URL != old.URL || next.Title != old.Title || next.Owner != old.Owner ||
		next.HandoffReason != old.HandoffReason || next.HandoffAt != old.HandoffAt {
		m.save()
	}
}

func (m *manager) destroyTab(sess *sessionState, t *tabState) {
	m.notifyWaiters(t, "load", errors.New("tab is closed"))
	if t.view != nil {
		t.view.Close()
		t.view = nil
		t.viewSig.Set(nil)
	}
	t.loaded = ""
	tabs := slices.DeleteFunc(slices.Clone(sess.list()), func(x *tabState) bool { return x == t })
	sess.tabs.Set(tabs)
	sess.recent = slices.DeleteFunc(sess.recent, func(id string) bool { return id == t.id })
}

func (m *manager) closeTab(sess *sessionState, id string) {
	if sess == nil {
		return
	}
	t := sess.find(id)
	if t == nil {
		return
	}
	m.notifyWaiters(t, "load", errors.New("tab is closed"))
	wasActive := sess.active.Peek() == id
	// Drop the native view first so signals are not set during a later render.
	if t.view != nil {
		t.view.Close()
		t.view = nil
		t.viewSig.Set(nil)
	}
	t.loaded = ""
	tabs := slices.DeleteFunc(slices.Clone(sess.list()), func(x *tabState) bool { return x == t })
	sess.recent = slices.DeleteFunc(sess.recent, func(x string) bool { return x == id })
	if len(tabs) == 0 {
		sess.next++
		blank := m.makeTab(sess.id, fmt.Sprintf("t%d", sess.next), "", "", ownerHuman)
		sess.next++
		tabs = append(tabs, blank)
		sess.active.Set(blank.id)
		sess.recent = append(sess.recent, blank.id)
	} else if wasActive {
		next := ""
		for i := len(sess.recent) - 1; i >= 0; i-- {
			for _, x := range tabs {
				if x.id == sess.recent[i] {
					next = x.id
					break
				}
			}
			if next != "" {
				break
			}
		}
		if next == "" {
			next = tabs[0].id
		}
		sess.active.Set(next)
	}
	sess.tabs.Set(tabs)
	if !slices.Contains(sess.recent, sess.active.Peek()) {
		sess.recent = append(sess.recent, sess.active.Peek())
	}
	m.save()
}

func (m *manager) setActive(sess *sessionState, id string) {
	if sess == nil || sess.find(id) == nil {
		return
	}
	if sess.active.Peek() != id {
		sess.active.Set(id)
	}
	sess.recent = slices.DeleteFunc(sess.recent, func(x string) bool { return x == id })
	sess.recent = append(sess.recent, id)
	m.save()
}

func (m *manager) moveTab(sess *sessionState, id string, to int) {
	if sess == nil || to < 0 {
		return
	}
	tabs := slices.Clone(sess.list())
	from := -1
	for i, t := range tabs {
		if t.id == id {
			from = i
			break
		}
	}
	if from < 0 || from == to || to >= len(tabs) {
		return
	}
	moved := tabs[from]
	tabs = append(tabs[:from], tabs[from+1:]...)
	tabs = append(tabs, nil)
	copy(tabs[to+1:], tabs[to:])
	tabs[to] = moved
	sess.tabs.Set(tabs)
	m.save()
}

func viewerFor(m *manager, win *mygo.Window, t *tabState) *mygo.WebView {
	if m.window == nil && win != nil {
		m.window = win
	}
	if m.window == nil {
		return nil
	}
	if !m.winHooked {
		m.winHooked = true
		m.window.OnClosed(func() { m.shutdown() })
	}
	if t.view != nil {
		return t.view
	}
	if m.webSession == nil {
		m.webSession = mygo.NewSession(browserSession)
	}
	light, dark := m.backgrounds()
	v, err := m.window.NewWebView(mygo.WebViewOptions{
		BackgroundColor: fmt.Sprintf("light-dark(%s,%s)", light, dark),
		Page: mygo.PageOptions{
			Session:         m.webSession,
			DevTools:        mygo.DevToolsAuto,
			SwipeNavigation: true,
		},
	})
	if err != nil {
		m.updateTab(t, func(tv *tabView) {
			tv.Loading = false
			tv.Error = err.Error()
			tv.ErrorCode = -1
		})
		return nil
	}
	t.view = v
	m.setupPage(t, v)
	t.viewSig.Set(v)
	return v
}

func (m *manager) backgrounds() (string, string) {
	if app := m.appPtr(); app != nil {
		pals := app.Palettes.Peek()
		light := pals.Light.Paper
		dark := pals.Dark.Paper
		return fmt.Sprintf("#%02x%02x%02x", light.R, light.G, light.B), fmt.Sprintf("#%02x%02x%02x", dark.R, dark.G, dark.B)
	}
	pals := theme.DefaultPalettes()
	light := pals.Light.Paper
	dark := pals.Dark.Paper
	return fmt.Sprintf("#%02x%02x%02x", light.R, light.G, light.B), fmt.Sprintf("#%02x%02x%02x", dark.R, dark.G, dark.B)
}

func (m *manager) applyTheme(v *mygo.WebView) {
	if v == nil || v.IsDestroyed() {
		return
	}
	light, dark := m.backgrounds()
	_ = v.SetBackgroundColor(fmt.Sprintf("light-dark(%s,%s)", light, dark))
}

func (m *manager) uiLoopActive() bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.ctx != nil || m.onMain != nil
}

func (m *manager) postUI(fn func()) {
	m.mu.Lock()
	app := m.app
	ctx := m.ctx
	m.mu.Unlock()
	if app != nil && ctx != nil {
		app.Post(fn)
		return
	}
	if app != nil {
		fn()
		return
	}
	mygo.RunOnMain(fn)
}

func (m *manager) setupPage(t *tabState, v *mygo.WebView) {
	p := v.Page()
	p.SetWindowOpenHandler(func(req mygo.WindowOpenRequest) *mygo.WindowOptions {
		if normalized, problem := normalizeURL(req.URL); problem == "" && normalized != "" {
			m.postUI(func() { m.loadURL(t, normalized) })
		}
		return nil
	})
	p.SetPermissionHandler(func(req mygo.PermissionRequest) bool {
		return m.permissionDecision(t, req)
	})
	p.OnPageTitleUpdated(func(e *mygo.TitleEvent) {
		title := strings.TrimSpace(e.Title)
		m.postUI(func() { m.updateTab(t, func(tv *tabView) { tv.Title = title }) })
	})
	p.OnWillNavigate(func(e *mygo.NavigateEvent) {
		if _, problem := normalizeURL(e.URL); problem != "" {
			e.PreventDefault()
			if problem == "self" {
				msg := normalizeProblem(problem)
				m.postUI(func() { m.updateTab(t, func(tv *tabView) { tv.Problem = msg }) })
			}
			return
		}
		m.postUI(func() {
			m.updateTab(t, func(tv *tabView) { tv.Loading = true; tv.Error = ""; tv.ErrorCode = 0 })
		})
	})
	p.OnDidNavigate(func(rawURL string) {
		url := strings.TrimSpace(rawURL)
		if url == "" || strings.HasPrefix(strings.ToLower(url), "about:") {
			return
		}
		back, fwd := p.CanGoBack(), p.CanGoForward()
		m.postUI(func() {
			t.committed = url
			t.loaded = url
			t.refs = nil
			m.updateTab(t, func(tv *tabView) {
				tv.URL = url
				tv.Loading = true
				tv.Error = ""
				tv.ErrorCode = 0
				tv.Problem = ""
				tv.CanBack = back
				tv.CanForward = fwd
				tv.Annotating = false
				tv.AnnotateBusy = false
				tv.AnnotateCount = 0
				tv.Picking = false
				tv.PickBusy = false
			})
		})
	})
	p.OnDOMReady(func() {
		back, fwd := p.CanGoBack(), p.CanGoForward()
		m.postUI(func() {
			m.updateTab(t, func(tv *tabView) { tv.CanBack = back; tv.CanForward = fwd })
			m.notifyWaiters(t, "dom", nil)
		})
	})
	p.OnDidFinishLoad(func() {
		back, fwd := p.CanGoBack(), p.CanGoForward()
		m.postUI(func() {
			m.updateTab(t, func(tv *tabView) {
				tv.Loading = false
				tv.Error = ""
				tv.ErrorCode = 0
				tv.CanBack = back
				tv.CanForward = fwd
			})
			m.notifyWaiters(t, "load", nil)
		})
	})
	p.OnDidFailLoad(func(err *mygo.LoadError) {
		if err == nil || err.Code == -999 || err.Code == 102 {
			return
		}
		desc := err.Description
		if desc == "" {
			desc = err.Error()
		}
		code := err.Code
		m.postUI(func() {
			m.updateTab(t, func(tv *tabView) {
				tv.Loading = false
				tv.Error = desc
				tv.ErrorCode = code
			})
			m.notifyWaiters(t, "load", fmt.Errorf("navigation failed (%d): %s", code, desc))
		})
	})
	p.OnRenderProcessGone(func(reason string) {
		m.postUI(func() {
			m.updateTab(t, func(tv *tabView) {
				tv.Loading = false
				tv.Error = reason
				tv.ErrorCode = -1
			})
			m.notifyWaiters(t, "load", fmt.Errorf("render process gone: %s", reason))
		})
	})
	p.OnWillDownload(func(e *mygo.DownloadEvent) {
		name := filepath.Base(e.SuggestedName)
		if name == "" || name == "." || name == "/" {
			name = "download"
		}
		if dir := strings.TrimSpace(os.Getenv("ROVE_NATIVE_BROWSER_DOWNLOAD_DIR")); dir != "" {
			if os.MkdirAll(dir, 0o755) == nil {
				e.Path = filepath.Join(dir, name)
			}
		} else {
			e.Path = filepath.Join(filepath.Dir(e.Path), name)
		}
		started := strings.ReplaceAll(i18n.T("browser.downloadStarted"), "{name}", e.SuggestedName)
		m.postUI(func() { m.toast(started, false) })
	})
	p.OnDownloadDone(func(d *mygo.Download) {
		var err error
		path := d.Path
		if d.Err != nil {
			err = d.Err
		}
		m.postUI(func() {
			if err != nil {
				m.toast(strings.ReplaceAll(i18n.T("browser.downloadFailed"), "{error}", err.Error()), true)
				return
			}
			m.toast(strings.ReplaceAll(i18n.T("browser.downloadDone"), "{path}", path), false)
		})
	})
}

func (m *manager) toast(msg string, isErr bool) {
	if m.toastFn != nil {
		m.toastFn(msg, isErr)
		return
	}
	if m.ctx == nil {
		return
	}
	if isErr {
		m.ctx.AddToast(ui.Toast{Title: msg, Type: "error"})
	} else {
		m.ctx.Toast(msg)
	}
}

func (m *manager) ensureLoaded(win *mygo.Window, t *tabState) {
	if t == nil {
		return
	}
	v := viewerFor(m, win, t)
	if v == nil {
		return
	}
	cur := t.cur()
	if cur.URL == "" || t.loaded == cur.URL {
		return
	}
	target := cur.URL
	normalized, problem := normalizeURL(target)
	if problem != "" || normalized == "" {
		t.loaded = target
		if problem != "" {
			msg := normalizeProblem(problem)
			m.updateTab(t, func(tv *tabView) {
				tv.Loading = false
				tv.Error = ""
				tv.ErrorCode = 0
				tv.Problem = msg
			})
		}
		return
	}
	if normalized != target {
		target = normalized
		t.committed = target
		m.updateTab(t, func(tv *tabView) { tv.URL = target })
	}
	t.loaded = target
	m.updateTab(t, func(tv *tabView) { tv.Loading = true; tv.Error = ""; tv.ErrorCode = 0 })
	if err := v.Page().LoadURL(target); err != nil {
		t.loaded = ""
		m.updateTab(t, func(tv *tabView) {
			tv.Loading = false
			tv.Error = err.Error()
			tv.ErrorCode = -1
		})
		m.notifyWaiters(t, "load", err)
	}
}

func (m *manager) loadURL(t *tabState, raw string) {
	if t == nil {
		return
	}
	normalized, problem := normalizeURL(raw)
	if problem != "" {
		m.updateTab(t, func(tv *tabView) { tv.Problem = normalizeProblem(problem) })
		return
	}
	if normalized == "" {
		m.updateTab(t, func(tv *tabView) { tv.Problem = "" })
		return
	}
	m.updateTab(t, func(tv *tabView) {
		tv.URL = normalized
		tv.Loading = true
		tv.Error = ""
		tv.ErrorCode = 0
		tv.Problem = ""
	})
	if m.window == nil {
		t.committed = normalized
		m.updateTab(t, func(tv *tabView) { tv.Loading = false })
		return
	}
	if t.view == nil {
		m.ensureLoaded(m.window, t)
		return
	}
	t.loaded = normalized
	if err := t.view.Page().LoadURL(normalized); err != nil {
		t.loaded = ""
		m.updateTab(t, func(tv *tabView) {
			tv.Loading = false
			tv.Error = err.Error()
			tv.ErrorCode = -1
		})
		m.notifyWaiters(t, "load", err)
	}
}

func (m *manager) reload(t *tabState) {
	if t == nil {
		return
	}
	cur := t.cur()
	if t.view == nil {
		if cur.URL != "" {
			m.loadURL(t, cur.URL)
		}
		return
	}
	m.updateTab(t, func(tv *tabView) { tv.Problem = ""; tv.Error = ""; tv.ErrorCode = 0; tv.Loading = true })
	t.view.Page().Reload()
}

func (m *manager) stop(t *tabState) {
	if t == nil || t.view == nil {
		return
	}
	p := t.view.Page()
	p.Stop()
	back, fwd := p.CanGoBack(), p.CanGoForward()
	url := t.committed
	m.updateTab(t, func(tv *tabView) {
		tv.Loading = false
		if url == "" {
			url = p.URL()
			if strings.HasPrefix(strings.ToLower(url), "about:") {
				url = ""
			}
		}
		if url != "" {
			tv.URL = url
			t.loaded = url
		}
		tv.CanBack = back
		tv.CanForward = fwd
	})
}

func (m *manager) goBack(t *tabState) {
	if t == nil || t.view == nil || !t.view.Page().CanGoBack() {
		return
	}
	t.view.Page().GoBack()
}

func (m *manager) goForward(t *tabState) {
	if t == nil || t.view == nil || !t.view.Page().CanGoForward() {
		return
	}
	t.view.Page().GoForward()
}

func (m *manager) setProblem(t *tabState, key string) {
	m.updateTab(t, func(tv *tabView) { tv.Problem = normalizeProblem(key) })
}

func (m *manager) toggleDevTools(t *tabState) {
	if t == nil || t.view == nil {
		return
	}
	t.view.Page().ToggleDevTools()
	open := t.view.Page().IsDevToolsOpened()
	m.updateTab(t, func(tv *tabView) { tv.DevToolsOpen = open })
}

func (m *manager) permissionDecision(t *tabState, req mygo.PermissionRequest) bool {
	origin := req.Origin
	if origin == "" {
		origin = "unknown"
	}
	permNames := make([]string, 0, len(req.Permissions))
	for _, p := range req.Permissions {
		permNames = append(permNames, string(p))
	}
	known := true
	granted := true
	for _, name := range permNames {
		v, ok := m.permissions[origin][name]
		if !ok {
			known = false
			break
		}
		if !v {
			granted = false
		}
	}
	if known {
		return granted
	}
	if req.Permissions == nil {
		req.Permissions = []mygo.Permission{}
	}
	m.postUI(func() {
		t.perm.Set(permRequest{Origin: origin, Perms: permNames})
	})
	return false
}

func (m *manager) answerPermission(t *tabState, allow bool) {
	if t == nil {
		return
	}
	req := t.perm.Peek()
	if req.Origin == "" {
		return
	}
	if m.permissions[req.Origin] == nil {
		m.permissions[req.Origin] = map[string]bool{}
	}
	for _, p := range req.Perms {
		m.permissions[req.Origin][p] = allow
	}
	t.perm.Set(permRequest{})
	if allow && t.view != nil && !t.view.IsDestroyed() {
		m.updateTab(t, func(tv *tabView) { tv.Loading = true })
		t.view.Page().Reload()
	}
}

func (m *manager) handoff(t *tabState, owner, reason string) map[string]any {
	if t == nil {
		return nil
	}
	prev := t.cur().Owner
	if prev == "" {
		prev = ownerHuman
	}
	if owner != ownerHuman && owner != ownerAgent {
		if prev == ownerAgent {
			owner = ownerHuman
		} else {
			owner = ownerAgent
		}
	}
	at := float64(time.Now().UnixMilli())
	m.updateTab(t, func(tv *tabView) {
		tv.Owner = owner
		tv.HandoffReason = reason
		tv.HandoffAt = at
		tv.HandoffDismissed = false
	})
	cur := t.cur()
	ev := map[string]any{
		"id":            t.id,
		"taskId":        t.taskID,
		"url":           cur.URL,
		"title":         tabLabel(t),
		"owner":         owner,
		"previousOwner": prev,
		"at":            at,
	}
	if reason != "" {
		ev["reason"] = reason
	}
	if m.toastFn != nil || m.ctx != nil {
		target := tabLabel(t)
		if owner == ownerAgent {
			m.toast(strings.ReplaceAll(i18n.T("browser.handedToAgent"), "{id}", target), false)
		} else {
			m.toast(strings.ReplaceAll(i18n.T("browser.handedToHuman"), "{id}", target), false)
		}
	}
	return ev
}

func (m *manager) setContext(c *ui.Context) {
	if c == nil {
		return
	}
	m.mu.Lock()
	m.ctx = c
	app := m.app
	m.mu.Unlock()
	if app != nil {
		app.Attach(c)
	}
}

func (m *manager) shutdown() {
	for _, sess := range m.sessions {
		if sess.portsTimer != nil {
			sess.portsTimer.Stop()
			sess.portsTimer = nil
		}
		for _, t := range sess.list() {
			if t.view != nil {
				t.view.Close()
				t.view = nil
			}
		}
	}
	m.mu.Lock()
	ipc := m.ipc
	m.ipc = nil
	m.mu.Unlock()
	if ipc != nil {
		ipc.close()
	}
	managersMu.Lock()
	if pending == m {
		pending = nil
	}
	managersMu.Unlock()
}

func tabLabel(t *tabState) string {
	if t == nil {
		return ""
	}
	return tabLabelFrom(t.cur())
}

func tabLabelLive(t *tabState) string {
	if t == nil {
		return ""
	}
	return tabLabelFrom(t.state.Get())
}

func tabLabelFrom(v tabView) string {
	if strings.TrimSpace(v.Title) != "" {
		return strings.TrimSpace(v.Title)
	}
	if v.URL == "" {
		return i18n.T("browser.newTab")
	}
	return urlLabel(v.URL)
}

func (m *manager) tabAlive(t *tabState) bool {
	if t == nil {
		return false
	}
	sess := m.sessions[t.taskID]
	return sess != nil && sess.find(t.id) == t
}

func (m *manager) findTab(taskID, id string) *tabState {
	if taskID != "" {
		sess := m.sessionFor(taskID)
		if sess == nil {
			return nil
		}
		if id == "" {
			return sess.activeTab()
		}
		return sess.find(id)
	}
	if id != "" {
		if sess := m.managerActiveSession(); sess != nil {
			if t := sess.find(id); t != nil {
				return t
			}
		}
		var hit *tabState
		for _, sess := range m.sessions {
			if t := sess.find(id); t != nil {
				if hit != nil {
					return nil
				}
				hit = t
			}
		}
		return hit
	}
	if sess := m.managerActiveSession(); sess != nil {
		return sess.activeTab()
	}
	return nil
}

func (m *manager) addWaiter(t *tabState, kind string) chan error {
	ch := make(chan error, 1)
	t.waiters = append(t.waiters, navWaiter{kind: kind, ch: ch})
	return ch
}

func (m *manager) notifyWaiters(t *tabState, kind string, err error) {
	if t == nil || len(t.waiters) == 0 {
		return
	}
	kept := t.waiters[:0]
	for _, w := range t.waiters {
		match := err != nil || w.kind == kind || kind == "load"
		if !match {
			kept = append(kept, w)
			continue
		}
		select {
		case w.ch <- err:
		default:
		}
	}
	t.waiters = kept
}

func (m *manager) managerActiveSession() *sessionState {
	app := m.appPtr()
	if app == nil {
		return nil
	}
	id := app.Selected.Peek()
	if id == "" {
		return nil
	}
	return m.sessionFor(id)
}
