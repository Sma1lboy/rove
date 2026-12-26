package update

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type Info struct {
	HasUpdate bool    `json:"hasUpdate"`
	Latest    string  `json:"latest"`
	Current   string  `json:"current"`
	Source    *string `json:"source"`
}

type ReleaseNote struct {
	Version string `json:"version"`
	Body    string `json:"body"`
	URL     string `json:"url"`
}

type checkReply struct {
	Current string        `json:"current"`
	Info    *Info         `json:"info"`
	Notes   []ReleaseNote `json:"notes"`
}

type RunStatus struct {
	Running bool   `json:"running"`
	Command string `json:"command"`
	Code    *int   `json:"code"`
	Output  string `json:"output"`
}

type statusState struct {
	Has     bool
	Running bool
	Command string
	Code    *int
	Output  string
}

type whatsNewState struct {
	Active bool
	From   string
	To     string
	Notes  *ReleaseNote
	Loaded bool
	Failed bool
}

type Model struct {
	checking   *ui.Signal[bool]
	checked    *ui.Signal[bool]
	checkErr   *ui.Signal[bool]
	current    *ui.Signal[string]
	info       *ui.Signal[*Info]
	notes      *ui.Signal[[]ReleaseNote]
	status     *ui.Signal[statusState]
	busy       *ui.Signal[bool]
	restarting *ui.Signal[bool]
	notice     *ui.Signal[string]
	whatsNew   *ui.Signal[whatsNewState]

	started        bool
	prevPage       string
	request        func(context.Context, string, any, any) error
	post           func(func())
	ctx            *ui.Context
}

var (
	modelsMu sync.Mutex
	models   = map[*state.App]*Model{}
)

func modelFor(app *state.App) *Model {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	if m := models[app]; m != nil {
		return m
	}
	m := &Model{
		checking:   ui.NewSignal(false),
		checked:    ui.NewSignal(false),
		checkErr:   ui.NewSignal(false),
		current:    ui.NewSignal(""),
		info:       ui.NewSignalFunc[*Info](nil, func(a, b *Info) bool { return a == b }),
		notes:      ui.NewSignalFunc([]ReleaseNote(nil), func(a, b []ReleaseNote) bool { return reflect.DeepEqual(a, b) }),
		status:     ui.NewSignal(statusState{}),
		busy:       ui.NewSignal(false),
		restarting: ui.NewSignal(false),
		notice:     ui.NewSignal(""),
		whatsNew:   ui.NewSignal(whatsNewState{}),
		request:    app.Client.Request,
		post:       app.Post,
	}
	models[app] = m
	return m
}

func fill(text string, kv ...string) string {
	pairs := make([]string, 0, len(kv))
	for i := 0; i+1 < len(kv); i += 2 {
		pairs = append(pairs, "{"+kv[i]+"}", kv[i+1])
	}
	return strings.NewReplacer(pairs...).Replace(text)
}

func errorText(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}

func releaseURL(version string) string {
	return "https://github.com/Sma1lboy/rove/releases/tag/v" + version
}

func notesVersion(version string) string {
	if i := strings.Index(version, "-"); i >= 0 && !strings.HasPrefix(version[i:], "-next.") {
		return version[:i]
	}
	return version
}

func semver(version string) [3]int {
	var out [3]int
	parts := strings.FieldsFunc(version, func(r rune) bool { return r == '.' || r == '-' })
	for i := 0; i < len(parts) && i < 3; i++ {
		n, _ := strconv.Atoi(parts[i])
		out[i] = n
	}
	return out
}

func newerVersion(a, b string) bool {
	x, y := semver(a), semver(b)
	for i := 0; i < 3; i++ {
		if x[i] != y[i] {
			return x[i] > y[i]
		}
	}
	return false
}

func seenFile() (string, error) {
	if dir := os.Getenv("ROVE_NATIVE_STATE_DIR"); dir != "" {
		return filepath.Join(dir, "whats-new-seen"), nil
	}
	dir, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "rove-native", "whats-new-seen"), nil
}

func readSeen() string {
	path, err := seenFile()
	if err != nil {
		return ""
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(data))
}

func writeSeen(version string) {
	path, err := seenFile()
	if err != nil {
		return
	}
	if os.MkdirAll(filepath.Dir(path), 0o755) != nil {
		return
	}
	_ = os.WriteFile(path, []byte(version), 0o644)
}

func (m *Model) ensure(app *state.App) {
	if m.started {
		return
	}
	m.started = true
	m.check(app)
	m.poll(app)
}

func (m *Model) check(app *state.App) {
	if m.checking.Peek() {
		return
	}
	m.checking.Set(true)
	m.checked.Set(false)
	m.checkErr.Set(false)
	m.notice.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
		defer cancel()
		var reply checkReply
		err := m.request(ctx, "update.check", map[string]any{
			"force": true, "locale": i18n.LocalePeek(), "channel": "latest",
		}, &reply)
		m.post(func() {
			m.checking.Set(false)
			m.checked.Set(true)
			if err != nil {
				m.checkErr.Set(true)
				m.info.Set(nil)
				m.notes.Set(nil)
				return
			}
			m.current.Set(reply.Current)
			m.info.Set(reply.Info)
			m.notes.Set(reply.Notes)
		})
	}()
}

func (m *Model) poll(app *state.App) {
	go func() {
		for {
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			var reply struct {
				Status *RunStatus `json:"status"`
			}
			err := m.request(ctx, "update.status", map[string]any{}, &reply)
			cancel()
			if err != nil {
				return
			}
			st := statusState{}
			if reply.Status != nil {
				st = statusState{
					Has: true, Running: reply.Status.Running, Command: reply.Status.Command,
					Code: reply.Status.Code, Output: reply.Status.Output,
				}
			}
			m.post(func() { m.status.Set(st) })
			if reply.Status == nil || !reply.Status.Running {
				return
			}
			time.Sleep(time.Second)
		}
	}()
}

func (m *Model) runUpdate(app *state.App) {
	if m.busy.Peek() {
		return
	}
	m.busy.Set(true)
	m.notice.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		var reply struct {
			Status *RunStatus `json:"status"`
		}
		err := m.request(ctx, "update.run", map[string]any{}, &reply)
		m.post(func() {
			m.busy.Set(false)
			if err != nil {
				var api *bridge.APIError
				if errors.As(err, &api) && api.Code == "BUSY" {
					m.poll(app)
					return
				}
				m.notice.Set(fill(i18n.Peek("update.webStartFailed"), "error", errorText(err)))
				return
			}
			st := statusState{}
			if reply.Status != nil {
				st = statusState{
					Has: true, Running: reply.Status.Running, Command: reply.Status.Command,
					Code: reply.Status.Code, Output: reply.Status.Output,
				}
			}
			m.status.Set(st)
			if reply.Status != nil && reply.Status.Running {
				m.poll(app)
			}
		})
	}()
}

func (m *Model) restart(app *state.App) {
	if m.restarting.Peek() {
		return
	}
	m.restarting.Set(true)
	m.notice.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		err := m.request(ctx, "update.restart", map[string]any{}, nil)
		m.post(func() {
			if err != nil {
				m.restarting.Set(false)
				m.notice.Set(fill(i18n.Peek("update.webStartFailed"), "error", errorText(err)))
			}
		})
	}()
}

func (m *Model) openRelease() {
	url := ""
	notes := m.notes.Peek()
	if len(notes) > 0 && notes[0].URL != "" {
		url = notes[0].URL
	}
	if url == "" {
		version := ""
		if info := m.info.Peek(); info != nil {
			version = info.Latest
		}
		if version == "" {
			version = m.current.Peek()
		}
		if version != "" {
			url = releaseURL(version)
		}
	}
	if url == "" {
		m.notice.Set(i18n.Peek("update.releaseUrlUnavailable"))
		return
	}
	if err := mygo.Shell.OpenExternal(url); err != nil {
		m.notice.Set(i18n.Peek("update.statusReleaseError"))
		return
	}
	m.notice.Set(i18n.Peek("update.statusReleaseOpened"))
}

func (m *Model) loadWhatsNew(app *state.App, version, from string) {
	m.whatsNew.Set(whatsNewState{Active: true, From: from, To: version})
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Notes *ReleaseNote `json:"notes"`
		}
		err := m.request(ctx, "release.notes", map[string]any{
			"version": notesVersion(version), "locale": i18n.LocalePeek(),
		}, &reply)
		m.post(func() {
			cur := m.whatsNew.Peek()
			if !cur.Active || cur.To != version {
				return
			}
			cur.Loaded = true
			if err != nil {
				cur.Failed = true
			} else {
				cur.Notes = reply.Notes
			}
			m.whatsNew.Set(cur)
		})
	}()
}

func (m *Model) dismissWhatsNew(app *state.App) {
	st := m.whatsNew.Get()
	if !st.Active {
		return
	}
	m.whatsNew.Set(whatsNewState{})
	if m.prevPage != "" && app.Page.Peek() == "whats-new" {
		app.Page.Set(m.prevPage)
	} else if app.Page.Peek() == "whats-new" {
		app.Page.Set("")
	}
	m.prevPage = ""
}

func (m *Model) openWhatsNew(app *state.App) {
	hello := app.Conn.Peek().Hello
	version := ""
	if hello != nil {
		version = hello.RoveVersion
	}
	from := readSeen()
	if version != "" && from == "" {
		writeSeen(version)
	}
	m.prevPage = app.Page.Peek()
	if m.prevPage == "whats-new" {
		m.prevPage = ""
	}
	if version == "" {
		version = m.current.Peek()
	}
	m.loadWhatsNew(app, version, from)
	app.Page.Set("whats-new")
}

func Watch(app *state.App) {
	app.Client.OnOpen(func() {
		go func() {
			for i := 0; i < 30; i++ {
				hello := app.Conn.Peek().Hello
				if hello != nil && strings.TrimSpace(hello.RoveVersion) != "" {
					version := strings.TrimSpace(hello.RoveVersion)
					app.Post(func() {
						seen := readSeen()
						writeSeen(version)
						if seen == "" || !newerVersion(version, seen) {
							return
						}
						m := modelFor(app)
						m.prevPage = app.Page.Peek()
						if m.prevPage == "whats-new" {
							m.prevPage = ""
						}
						m.loadWhatsNew(app, version, seen)
						app.Page.Set("whats-new")
					})
					return
				}
				time.Sleep(100 * time.Millisecond)
			}
		}()
	})
}
