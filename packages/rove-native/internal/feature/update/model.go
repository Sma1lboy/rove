package update

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const (
	pageID       = "update"
	pollEvery    = time.Second
	checkTimeout = 45 * time.Second
	callTimeout  = 20 * time.Second
	releaseBase  = "https://github.com/Sma1lboy/rove/releases/tag/v"
)

type note struct {
	Version string `json:"version"`
	URL     string `json:"url"`
	Body    string `json:"body"`
}

type source struct {
	Commit string `json:"commit"`
}

type info struct {
	Current   string  `json:"current"`
	Latest    string  `json:"latest"`
	HasUpdate bool    `json:"hasUpdate"`
	Channel   string  `json:"channel"`
	Source    *source `json:"source"`
}

type checkReply struct {
	Current string `json:"current"`
	Info    *info  `json:"info"`
	Notes   []note `json:"notes"`
}

type runStatus struct {
	Running bool   `json:"running"`
	Command string `json:"command"`
	Code    *int   `json:"code"`
	Output  string `json:"output"`
}

type statusReply struct {
	Status *runStatus `json:"status"`
}

type Model struct {
	app      *state.App
	request  func(ctx context.Context, op string, args any, out any) error
	post     func(func())
	spawn    func(func())
	schedule func(time.Duration, func())
	open     func(string) error

	mu       sync.Mutex
	gen      int
	starting bool

	// UI thread only.
	store    store
	started  bool
	hidden   bool
	due      bool
	auto     bool
	cycle    int
	runSeen  bool
	otherSet map[string]*ui.Signal[bool]

	Checked    *ui.Signal[bool]
	Reply      *ui.Signal[checkReply]
	Run        *ui.Signal[*runStatus]
	Notice     *ui.Signal[string]
	Restarting *ui.Signal[bool]
	Notify     *ui.Signal[bool]
	LogOpen    *ui.Signal[bool]
	Ask        *ui.Signal[*ask]
	News       *ui.Signal[*news]
}

var models = map[*state.App]*Model{}

func modelFor(app *state.App) *Model {
	if m, ok := models[app]; ok {
		return m
	}
	m := newModel(app)
	models[app] = m
	return m
}

func newModel(app *state.App) *Model {
	return &Model{
		app:     app,
		request: app.Client.Request,
		post:    app.Post,
		spawn:   func(fn func()) { go fn() },
		schedule: func(d time.Duration, fn func()) {
			time.AfterFunc(d, fn)
		},
		open:       mygo.Shell.OpenExternal,
		store:      loadStore(app.StateDir),
		otherSet:   map[string]*ui.Signal[bool]{},
		Checked:    ui.NewSignal(false),
		Reply:      ui.NewSignalFunc(checkReply{}, nil),
		Run:        ui.NewSignalFunc[*runStatus](nil, nil),
		Notice:     ui.NewSignal(""),
		Restarting: ui.NewSignal(false),
		Notify:     ui.NewSignal(true),
		LogOpen:    ui.NewSignal(false),
		Ask:        ui.NewSignal[*ask](nil),
		News:       ui.NewSignal[*news](nil),
	}
}

func (m *Model) generation() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.gen
}

func (m *Model) bump() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.gen++
	return m.gen
}

func (m *Model) live(gen int) bool {
	return m.generation() == gen && m.app.Page.Peek() == pageID
}

// Begin keeps the last check result on screen while it asks again.
func (m *Model) Begin(locale string) {
	gen := m.bump()
	m.mu.Lock()
	m.starting = false
	m.mu.Unlock()
	m.post(func() {
		m.Checked.Set(false)
		m.Run.Set(nil)
		m.runSeen = false
		m.Notice.Set("")
		m.Restarting.Set(false)
	})
	m.spawn(func() { m.pollStatus(gen) })
	m.spawn(func() { m.pageCheck(gen, locale) })
}

func (m *Model) Retry(locale string) {
	if !m.Checked.Peek() {
		return
	}
	gen := m.generation()
	m.Checked.Set(false)
	m.spawn(func() { m.pageCheck(gen, locale) })
}

// prefs reads the two update prefs that state.Prefs does not decode.
func (m *Model) prefs() (channel string) {
	ctx, cancel := context.WithTimeout(context.Background(), callTimeout)
	defer cancel()
	var reply bridge.PrefsReply
	if err := m.request(ctx, "prefs.get", nil, &reply); err != nil {
		return "latest"
	}
	notify := true
	if raw, ok := reply.Prefs["updateNotify"]; ok {
		_ = json.Unmarshal(raw, &notify)
	}
	m.post(func() { m.Notify.Set(notify) })
	if c := reply.String("updateChannel"); c != "" {
		return c
	}
	return "latest"
}

func (m *Model) fetch(locale string) (checkReply, error) {
	channel := m.prefs()
	ctx, cancel := context.WithTimeout(context.Background(), checkTimeout)
	defer cancel()
	var reply checkReply
	err := m.request(ctx, "update.check", map[string]any{"force": true, "locale": locale, "channel": channel}, &reply)
	return reply, err
}

func (m *Model) pageCheck(gen int, locale string) {
	reply, err := m.fetch(locale)
	m.post(func() {
		if err == nil {
			m.Reply.Set(reply)
		}
		if m.generation() != gen {
			return
		}
		if m.app.Page.Peek() != pageID {
			m.auto = false
			return
		}
		m.Checked.Set(true)
		m.runAuto()
	})
}

// runAuto starts the run the prompt's Update click asked for, at most once.
func (m *Model) runAuto() {
	if !m.auto {
		return
	}
	m.auto = false
	m.Update()
}

func (m *Model) setRun(r *runStatus) {
	failed := r != nil && !r.Running && (r.Code == nil || *r.Code != 0)
	if !m.runSeen || failed != m.failed() {
		m.LogOpen.Set(failed)
	}
	m.runSeen = r != nil
	m.Run.Set(r)
}

func (m *Model) failed() bool {
	r := m.Run.Peek()
	return r != nil && !r.Running && (r.Code == nil || *r.Code != 0)
}

func (m *Model) pollStatus(gen int) {
	ctx, cancel := context.WithTimeout(context.Background(), callTimeout)
	defer cancel()
	var reply statusReply
	err := m.request(ctx, "update.status", map[string]any{}, &reply)
	m.post(func() {
		if err != nil || !m.live(gen) {
			return
		}
		m.setRun(reply.Status)
		if reply.Status != nil && reply.Status.Running {
			m.schedule(pollEvery, func() { m.pollStatus(gen) })
		}
	})
}

func (m *Model) info() *info {
	return m.Reply.Peek().Info
}

func (m *Model) Installed() bool {
	r := m.Run.Peek()
	return r != nil && !r.Running && r.Code != nil && *r.Code == 0
}

func (m *Model) CanUpdate() bool {
	in := m.info()
	r := m.Run.Peek()
	return in != nil && in.HasUpdate && (r == nil || !r.Running) && !m.Installed()
}

func (m *Model) Update() {
	if !m.CanUpdate() {
		return
	}
	m.mu.Lock()
	if m.starting {
		m.mu.Unlock()
		return
	}
	m.starting = true
	gen := m.gen
	m.mu.Unlock()
	m.Notice.Set("")
	m.spawn(func() {
		ctx, cancel := context.WithTimeout(context.Background(), callTimeout)
		defer cancel()
		var reply statusReply
		err := m.request(ctx, "update.run", map[string]any{}, &reply)
		m.post(func() {
			m.mu.Lock()
			m.starting = false
			m.mu.Unlock()
			if m.generation() != gen {
				return
			}
			if err == nil {
				m.setRun(reply.Status)
				m.spawn(func() { m.pollStatus(gen) })
				return
			}
			var api *bridge.APIError
			if errors.As(err, &api) && api.Code == "BUSY" {
				m.spawn(func() { m.pollStatus(gen) })
				return
			}
			m.Notice.Set(fill("update.startFailed", "error", kit.ErrorText(err)))
		})
	})
}

func (m *Model) Restart() {
	if !m.Installed() || m.Restarting.Peek() {
		return
	}
	m.Restarting.Set(true)
	m.spawn(func() {
		ctx, cancel := context.WithTimeout(context.Background(), callTimeout)
		defer cancel()
		err := m.request(ctx, "update.restart", map[string]any{}, nil)
		var api *bridge.APIError
		if errors.As(err, &api) {
			m.post(func() { m.Restarting.Set(false) })
		}
	})
}

func (m *Model) ReleaseURL() string {
	r := m.Reply.Peek()
	if len(r.Notes) > 0 && r.Notes[0].URL != "" {
		return r.Notes[0].URL
	}
	if r.Info != nil && r.Info.Latest != "" {
		return releaseBase + r.Info.Latest
	}
	if r.Current != "" {
		return releaseBase + r.Current
	}
	return ""
}

func (m *Model) OpenRelease() {
	url := m.ReleaseURL()
	if url == "" {
		m.Notice.Set(i18n.Peek("update.releaseUrlNone"))
		return
	}
	if err := m.open(url); err != nil {
		m.Notice.Set(i18n.Peek("update.releaseError"))
		return
	}
	m.Notice.Set(i18n.Peek("update.releaseOpened"))
}

func (m *Model) Activate() {
	switch {
	case m.Installed():
		m.Restart()
	case m.CanUpdate():
		m.Update()
	default:
		m.OpenRelease()
	}
}

func (m *Model) Close() {
	m.bump()
	m.app.Page.Set("")
}

func installStep(output string) int {
	switch {
	case strings.Contains(output, "✓ "):
		return 2
	case strings.Contains(output, "Updating "):
		return 1
	}
	return 0
}

func fill(key string, kv ...string) string {
	return replace(i18n.T(key), kv)
}

func fillPeek(key string, kv ...string) string {
	return replace(i18n.Peek(key), kv)
}

func replace(text string, kv []string) string {
	for i := 0; i+1 < len(kv); i += 2 {
		text = strings.ReplaceAll(text, "{"+kv[i]+"}", kv[i+1])
	}
	return text
}

func codeText(c *int) string {
	if c == nil {
		return ""
	}
	return strconv.Itoa(*c)
}

// Check is a release check someone asked for: the sidebar chip follows its answer.
// Call it on the UI thread; done runs there too, with known false when the daemon could not tell.
func Check(app *state.App, channel string, done func(current, latest string, newer, known bool, err error)) {
	m, locale := modelFor(app), i18n.LocalePeek()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), checkTimeout)
		defer cancel()
		var reply checkReply
		err := app.Client.Request(ctx, "update.check", map[string]any{"force": true, "locale": locale, "channel": channel}, &reply)
		app.Post(func() {
			if err != nil || reply.Info == nil {
				done("", "", false, false, err)
				return
			}
			m.Reply.Set(reply)
			current := reply.Info.Current
			if current == "" {
				current = reply.Current
			}
			done(current, reply.Info.Latest, reply.Info.HasUpdate, true, nil)
		})
	}()
}
