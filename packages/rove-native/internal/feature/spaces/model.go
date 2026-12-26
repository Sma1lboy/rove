package spaces

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/pagebundle"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

var (
	modelsMu  sync.Mutex
	models    = map[*state.App]*Model{}
	lastModel *Model
)

func tr(key string) string     { return i18n.T(key) }
func trPeek(key string) string { return i18n.Peek(key) }

func fill(msg, name, value string) string {
	return strings.ReplaceAll(msg, "{"+name+"}", value)
}

func modelFor(app *state.App) *Model {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	m := models[app]
	if m == nil {
		m = newModel(app)
		models[app] = m
	}
	lastModel = m
	return m
}

var bindOnce sync.Once

func Register(r *feature.Registry) {
	bindOnce.Do(func() {
		mygo.BindAs("RoveSpace", &spaceBridge{})
	})
	r.AddSidebar("spaces", func(app *state.App, _ *feature.Registry) {
		sidebarView(app, modelFor(app))
	})
	r.AddPage(feature.Page{
		ID:    "spaces",
		Title: spacesPageTitle,
		Icon:  "planet",
		View:  func(app *state.App, _ *feature.Registry) { pageView(app, modelFor(app)) },
	})
	r.AddCommand(feature.Command{
		ID:       "spaces.open",
		Title:    func() string { return i18n.Peek("spaces.name") },
		Keywords: "space spaces 空间",
		Run: func(app *state.App) {
			m := modelFor(app)
			if m.selected != "" {
				app.Page.Set("spaces")
				m.ensureLive(m.selected)
			}
		},
	})
}

func spacesPageTitle() string {
	modelsMu.Lock()
	m := lastModel
	modelsMu.Unlock()
	if m == nil {
		return i18n.Peek("spaces.name")
	}
	if info, ok := m.spaceInfo(m.selected); ok {
		return info.Title
	}
	return i18n.Peek("spaces.name")
}

type runConfirm struct {
	Job      SpaceJobView   `json:"job"`
	Prompt   string         `json:"prompt"`
	Params   map[string]any `json:"params"`
	MayAllow bool           `json:"mayAllow"`
}

type spaceHost struct {
	app         *state.App
	live        *liveSpace
	win         *mygo.Window
	view        *mygo.WebView
	page        *mygo.Page
	docPath     string
	started     bool
	errs        []string
	reported    bool
	pendingOpen *ui.Signal[string]
	runConfirm  *ui.Signal[*runConfirm]
	pageErr     *ui.Signal[string]
	timer       *time.Timer
}

type liveSpace struct {
	m         *Model
	space     string
	info      SpaceInfo
	rev       int
	rows      map[string]SpaceRow
	rowKeys   []string
	sessions  []SpaceSession
	runs      []SpaceRun
	jobs      []SpaceJobView
	opened    bool
	loading   bool
	failed    string
	version   int
	triedGood bool
	html      string
	host      *spaceHost
	revSig    *ui.Signal[int]
	timer     *time.Timer
	closed    bool
}

func (l *liveSpace) bump() { l.revSig.Update(func(v int) int { return v + 1 }) }

type Model struct {
	app      *state.App
	ctx      *ui.Context
	spaces   []SpaceInfo
	loaded   bool
	loading  bool
	failed   bool
	err      string
	rev      *ui.Signal[int]
	selected string
	live     map[string]*liveSpace

	shareOpen     *ui.Signal[bool]
	shareLoading  *ui.Signal[bool]
	shareLinks    *ui.Signal[[]SpaceLink]
	shareErr      *ui.Signal[string]
	shareBusy     *ui.Signal[bool]
	shareFresh    map[string]string
	shareFreshSig *ui.Signal[int]
	shareSpace    string

	versionsOpen    *ui.Signal[bool]
	versionsLoading *ui.Signal[bool]
	versionsList    *ui.Signal[[]SpaceVersion]
	versionsErr     *ui.Signal[string]
	versionsMsg     *ui.Signal[string]
	versionsBusy    *ui.Signal[bool]
	versionsSpace   string
	versionsRev     *ui.Signal[int]
	versionsPicked  int
}

func (m *Model) bump() { m.rev.Update(func(v int) int { return v + 1 }) }

func newModel(app *state.App) *Model {
	m := &Model{
		app: app, live: map[string]*liveSpace{},
		rev:       ui.NewSignal(0),
		shareOpen: ui.NewSignal(false), shareLoading: ui.NewSignal(false),
		shareLinks: ui.NewSignalFunc([]SpaceLink(nil), nil), shareErr: ui.NewSignal(""), shareBusy: ui.NewSignal(false),
		shareFresh: map[string]string{}, shareFreshSig: ui.NewSignal(0),
		versionsOpen: ui.NewSignal(false), versionsLoading: ui.NewSignal(false),
		versionsList: ui.NewSignalFunc([]SpaceVersion(nil), nil), versionsErr: ui.NewSignal(""),
		versionsMsg: ui.NewSignal(""), versionsBusy: ui.NewSignal(false), versionsRev: ui.NewSignal(0),
	}
	app.Client.On("spaces", func(raw json.RawMessage) {
		var payload struct {
			Spaces []SpaceInfo `json:"spaces"`
		}
		if json.Unmarshal(raw, &payload) != nil {
			return
		}
		app.Post(func() {
			m.applySpaces(payload.Spaces)
		})
	})
	app.Client.On("space.data", func(raw json.RawMessage) {
		var ev struct {
			Space   string        `json:"space"`
			Rev     int           `json:"rev"`
			Changes []SpaceChange `json:"changes"`
		}
		if json.Unmarshal(raw, &ev) != nil {
			return
		}
		app.Post(func() {
			if l := m.live[ev.Space]; l != nil {
				l.hear(ev.Rev, ev.Changes)
			}
		})
	})
	app.Client.On("space.sessions", func(raw json.RawMessage) {
		var ev struct {
			Space    string         `json:"space"`
			Sessions []SpaceSession `json:"sessions"`
		}
		if json.Unmarshal(raw, &ev) != nil {
			return
		}
		app.Post(func() {
			if l := m.live[ev.Space]; l != nil {
				l.sessions = ev.Sessions
				l.emit(map[string]any{"type": "sessions", "sessions": ev.Sessions})
				l.bump()
			}
		})
	})
	app.Client.On("space.runs", func(raw json.RawMessage) {
		var ev struct {
			Space string   `json:"space"`
			Run   SpaceRun `json:"run"`
		}
		if json.Unmarshal(raw, &ev) != nil {
			return
		}
		app.Post(func() {
			if l := m.live[ev.Space]; l != nil {
				l.addRun(ev.Run)
			}
		})
	})
	app.Client.On("space.again", func(json.RawMessage) {
		app.Post(func() {
			for _, l := range m.live {
				l.open()
			}
		})
	})
	app.Client.On("space.check", func(raw json.RawMessage) {
		var ev struct {
			Space   string `json:"space"`
			Version int    `json:"version"`
		}
		if json.Unmarshal(raw, &ev) != nil {
			return
		}
		go m.checkSpace(ev.Space, ev.Version)
	})
	app.Client.OnOpen(func() {
		go m.fetchList()
	})
	return m
}

func (m *Model) applySpaces(list []SpaceInfo) {
	m.spaces = list
	m.loaded = true
	m.failed = false
	m.err = ""
	for _, info := range list {
		if l := m.live[info.Space]; l != nil {
			l.info = info
		}
	}
	m.bump()
}

func (m *Model) fetchList() {
	var reply struct {
		Spaces []SpaceInfo `json:"spaces"`
	}
	err := callSpace(m.app, "space.list", map[string]any{}, &reply)
	m.app.Post(func() {
		if err != nil {
			m.err = spaceErrorText(err)
			if !m.loaded {
				m.failed = true
			}
			m.bump()
			return
		}
		m.applySpaces(reply.Spaces)
	})
}

func (m *Model) spaceInfo(id string) (SpaceInfo, bool) {
	for _, info := range m.spaces {
		if info.Space == id {
			return info, true
		}
	}
	return SpaceInfo{}, false
}

func (m *Model) ensureLive(space string) *liveSpace {
	l := m.live[space]
	if l != nil {
		return l
	}
	info, _ := m.spaceInfo(space)
	l = &liveSpace{
		m: m, space: space, info: info, rows: map[string]SpaceRow{},
		revSig: ui.NewSignal(0),
	}
	host := &spaceHost{
		app: m.app, live: l,
		pendingOpen: ui.NewSignal(""), runConfirm: ui.NewSignal[*runConfirm](nil), pageErr: ui.NewSignal(""),
	}
	l.host = host
	m.live[space] = l
	return l
}

func (l *liveSpace) open() {
	if l.closed || l.loading {
		return
	}
	l.loading = true
	if !l.opened {
		l.failed = ""
	}
	l.bump()
	var since *int
	if l.opened {
		r := l.rev
		since = &r
	}
	space, m := l.space, l.m
	go func() {
		raw, err := openSpace(m.app, space, since)
		m.app.Post(func() {
			l.loading = false
			if l.closed {
				return
			}
			if err != nil {
				if spaceErrorText(err) != "NOT_CONNECTED" {
					l.failed = spaceErrorText(err)
				}
				l.bump()
				return
			}
			l.failed = ""
			first := !l.opened
			l.applyOpen(raw)
			if first {
				l.version = l.info.Version
				if l.version == 0 {
					l.version = l.info.Good
				}
				l.loadPage(l.version)
			}
		})
	}()
}

func (l *liveSpace) applyOpen(raw json.RawMessage) {
	var reply struct {
		Info     SpaceInfo       `json:"info"`
		Data     json.RawMessage `json:"data"`
		Sessions []SpaceSession  `json:"sessions"`
		Runs     []SpaceRun      `json:"runs"`
		Jobs     []SpaceJobView  `json:"jobs"`
	}
	if json.Unmarshal(raw, &reply) != nil {
		return
	}
	if reply.Info.Space != "" {
		l.info = reply.Info
	}
	l.sessions = reply.Sessions
	l.runs = reply.Runs
	l.jobs = reply.Jobs
	var data struct {
		Rev      int           `json:"rev"`
		Changes  []SpaceChange `json:"changes"`
		Snapshot *struct {
			Rev  int        `json:"rev"`
			Rows []SpaceRow `json:"rows"`
		} `json:"snapshot"`
	}
	if json.Unmarshal(reply.Data, &data) == nil {
		if data.Snapshot != nil {
			l.rows = map[string]SpaceRow{}
			for _, row := range data.Snapshot.Rows {
				l.rows[row.Key] = row
			}
			l.rev = data.Snapshot.Rev
			l.rebuildKeys()
			if l.host != nil && l.host.started {
				l.emit(map[string]any{"type": "rows", "rev": l.rev, "rows": l.rowList()})
			}
		} else if len(data.Changes) > 0 {
			l.applyChanges(data.Rev, data.Changes)
		} else {
			l.rev = data.Rev
		}
	}
	l.opened = true
	l.bump()
}

func (l *liveSpace) rebuildKeys() {
	keys := make([]string, 0, len(l.rows))
	for k := range l.rows {
		keys = append(keys, k)
	}
	sortStrings(keys)
	l.rowKeys = keys
}

func sortStrings(keys []string) {
	for i := 1; i < len(keys); i++ {
		for j := i; j > 0 && keys[j] < keys[j-1]; j-- {
			keys[j], keys[j-1] = keys[j-1], keys[j]
		}
	}
}

func (l *liveSpace) rowList() []SpaceRow {
	l.rebuildKeys()
	out := make([]SpaceRow, 0, len(l.rowKeys))
	for _, k := range l.rowKeys {
		out = append(out, l.rows[k])
	}
	return out
}

func (l *liveSpace) applyChanges(rev int, changes []SpaceChange) {
	for _, ch := range changes {
		if ch.Removed {
			delete(l.rows, ch.Key)
			continue
		}
		l.rows[ch.Key] = SpaceRow{Key: ch.Key, Value: ch.Value, Rev: ch.Rev, By: ch.By, At: ch.At}
	}
	l.rev = rev
}

func (l *liveSpace) hear(rev int, changes []SpaceChange) {
	if !l.opened {
		return
	}
	if rev > l.rev && len(changes) > 0 && changes[0].Rev != l.rev+1 && rev != l.rev+1 {
		l.open()
		return
	}
	l.applyChanges(rev, changes)
	l.emit(map[string]any{"type": "changes", "rev": rev, "changes": changes})
	l.bump()
}

func (l *liveSpace) addRun(run SpaceRun) {
	next := make([]SpaceRun, 0, len(l.runs)+1)
	for _, one := range l.runs {
		if one.ID != run.ID {
			next = append(next, one)
		}
	}
	next = append(next, run)
	l.runs = next
	l.emit(map[string]any{"type": "run", "run": run})
	l.bump()
}

func (l *liveSpace) loadPage(version int) {
	space, m := l.space, l.m
	go func() {
		read := func(path string) ([]byte, bool, int64, bool) {
			data, err := spaceFile(m.app, space, version, path)
			if err != nil {
				return nil, false, 0, false
			}
			return data, false, int64(len(data)), true
		}
		index, err := spaceFile(m.app, space, version, "index.html")
		var bundle *pagebundle.Bundle
		if err == nil {
			bundle = pagebundle.BundlePage(string(index), "index.html", read)
		}
		m.app.Post(func() {
			if l.closed {
				return
			}
			if err != nil || bundle == nil {
				if version != l.info.Good && l.info.Good > 0 && !l.triedGood {
					l.triedGood = true
					l.version = l.info.Good
					l.loadPage(l.info.Good)
					return
				}
				msg := spaceErrorText(err)
				if msg == "" {
					msg = trPeek("spaces.empty")
				}
				if l.host != nil {
					l.host.pageErr.Set(msg)
				}
				l.failed = msg
				l.bump()
				return
			}
			l.html = bundle.HTML
			l.version = version
			l.triedGood = false
			l.bump()
		})
	}()
}

func (l *liveSpace) theme() map[string]any {
	pals := l.m.app.Palettes.Peek()
	mode := l.m.app.Prefs.Peek().ThemeMode
	active := theme.Active(pals, mode, false)
	if mode == "auto" {
		if p := l.m.app.Palette.Peek(); p.Dark {
			active = pals.Dark
		} else {
			active = pals.Light
		}
	}
	return map[string]any{
		"mode": map[bool]string{true: "dark", false: "light"}[active.Dark],
		"colors": map[string]string{
			"paper":  colorHex(active.Paper),
			"inset":  colorHex(active.Inset),
			"line":   colorHex(active.Line),
			"ink":    colorHex(active.Ink),
			"subtle": colorHex(active.Subtle),
			"accent": colorHex(active.Accent),
		},
	}
}

func colorHex(c s.Color) string {
	return fmt.Sprintf("#%02x%02x%02x", c.R, c.G, c.B)
}

func (l *liveSpace) startEvent() map[string]any {
	return map[string]any{
		"type": "start", "me": map[string]string{"id": "", "name": "", "role": "owner"}, "rev": l.rev, "rows": l.rowList(),
		"sessions": l.sessions, "runs": l.runs, "jobs": l.jobs, "theme": l.theme(),
	}
}

func (l *liveSpace) emit(ev any) {
	if l.host != nil && l.host.started {
		l.host.deliver(ev)
	}
}

func (l *liveSpace) stop() {
	l.closed = true
	if l.timer != nil {
		l.timer.Stop()
		l.timer = nil
	}
	if l.host != nil {
		l.host.stop()
	}
}

func (h *spaceHost) deliver(ev any) {
	if h.page == nil {
		return
	}
	data, err := json.Marshal(ev)
	if err != nil {
		return
	}
	_, _ = h.page.Eval("window.__roveSpaceDeliver && window.__roveSpaceDeliver(" + string(data) + ")")
}

func (h *spaceHost) stop() {
	if h.view != nil {
		h.view.Destroy()
		h.view = nil
	}
	if h.page != nil {
		hostsMu.Lock()
		delete(hosts, h.page)
		hostsMu.Unlock()
		h.page = nil
	}
	if h.docPath != "" {
		_ = os.RemoveAll(filepath.Dir(h.docPath))
		h.docPath = ""
	}
	if h.timer != nil {
		h.timer.Stop()
		h.timer = nil
	}
}

func (m *Model) checkSpace(space string, version int) {
	if _, err := spaceFile(m.app, space, version, "index.html"); err != nil {
		spaceReport(m.app, space, version, false, []string{spaceErrorText(err)})
		return
	}
	spaceReport(m.app, space, version, true, nil)
}

func (m *Model) openShare(space string) {
	m.shareSpace = space
	m.shareFresh = map[string]string{}
	m.shareLinks.Set(nil)
	m.shareErr.Set("")
	m.shareBusy.Set(false)
	m.shareLoading.Set(true)
	m.shareOpen.Set(true)
	go func() {
		links, err := spaceLinks(m.app, space)
		m.app.Post(func() {
			m.shareLoading.Set(false)
			if err != nil {
				m.shareErr.Set(spaceErrorText(err))
				return
			}
			m.shareLinks.Set(links)
		})
	}()
}

func (m *Model) makeShare(role string) {
	if m.shareBusy.Peek() {
		return
	}
	m.shareBusy.Set(true)
	m.shareErr.Set("")
	space := m.shareSpace
	go func() {
		link, url, err := spaceShare(m.app, space, role)
		m.app.Post(func() {
			m.shareBusy.Set(false)
			if err != nil {
				m.shareErr.Set(fill(trPeek("spaces.share.failed"), "error", spaceErrorText(err)))
				return
			}
			m.shareFresh[role] = url
			m.shareFreshSig.Update(func(v int) int { return v + 1 })
			current := append([]SpaceLink(nil), m.shareLinks.Peek()...)
			out := make([]SpaceLink, 0, len(current)+1)
			for _, one := range current {
				if one.Role != role {
					out = append(out, one)
				}
			}
			out = append(out, link)
			m.shareLinks.Set(out)
		})
	}()
}

func (m *Model) stopShare(role string) {
	if m.shareBusy.Peek() {
		return
	}
	m.shareBusy.Set(true)
	m.shareErr.Set("")
	space := m.shareSpace
	go func() {
		err := spaceUnshare(m.app, space, role)
		m.app.Post(func() {
			m.shareBusy.Set(false)
			if err != nil {
				m.shareErr.Set(fill(trPeek("spaces.share.failed"), "error", spaceErrorText(err)))
				return
			}
			delete(m.shareFresh, role)
			m.shareFreshSig.Update(func(v int) int { return v + 1 })
			current := append([]SpaceLink(nil), m.shareLinks.Peek()...)
			out := make([]SpaceLink, 0, len(current))
			for _, one := range current {
				if one.Role != role {
					out = append(out, one)
				}
			}
			m.shareLinks.Set(out)
		})
	}()
}

func (m *Model) openVersions(space string) {
	m.versionsSpace = space
	m.versionsPicked = 0
	m.versionsList.Set(nil)
	m.versionsErr.Set("")
	m.versionsMsg.Set("")
	m.versionsBusy.Set(false)
	m.versionsLoading.Set(true)
	m.versionsOpen.Set(true)
	m.loadVersions()
}

func (m *Model) loadVersions() {
	space := m.versionsSpace
	m.versionsLoading.Set(true)
	m.versionsErr.Set("")
	go func() {
		list, err := spaceVersions(m.app, space)
		m.app.Post(func() {
			m.versionsLoading.Set(false)
			if err != nil {
				m.versionsErr.Set(spaceErrorText(err))
				return
			}
			m.versionsList.Set(list)
			m.versionsRev.Update(func(v int) int { return v + 1 })
		})
	}()
}

func (m *Model) restoreSpace(version int, data bool) {
	if m.versionsBusy.Peek() {
		return
	}
	m.versionsBusy.Set(true)
	m.versionsErr.Set("")
	space := m.versionsSpace
	go func() {
		err := spaceRestore(m.app, space, version, data)
		m.app.Post(func() {
			m.versionsBusy.Set(false)
			if err != nil {
				msg := spaceErrorText(err)
				m.versionsErr.Set(msg)
				return
			}
			m.versionsMsg.Set(fill(trPeek("spaces.versions.went"), "n", fmt.Sprint(version)))
			if l := m.live[space]; l != nil {
				l.open()
				l.loadPage(version)
			}
			m.loadVersions()
			go m.fetchList()
		})
	}()
}

func (m *Model) clearShared(to string) {
	if m.versionsBusy.Peek() {
		return
	}
	m.versionsBusy.Set(true)
	space := m.versionsSpace
	go func() {
		err := spaceClearShared(m.app, space, to)
		m.app.Post(func() {
			m.versionsBusy.Set(false)
			if err != nil {
				m.versionsErr.Set(spaceErrorText(err))
				return
			}
			m.versionsMsg.Set(trPeek("spaces.versions.cleared"))
			if l := m.live[space]; l != nil {
				l.open()
			}
			m.loadVersions()
			go m.fetchList()
		})
	}()
}
