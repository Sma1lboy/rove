package connectors

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

var models = map[*state.App]*model{}

func modelFor(app *state.App) *model {
	if m, ok := models[app]; ok {
		return m
	}
	m := &model{
		app:            app,
		request:        app.Client.Request,
		post:           app.Post,
		loading:        map[string]bool{},
		pending:        map[string]bool{},
		Selected:       ui.NewSignal(""),
		Flash:          ui.NewSignal(""),
		Late:           ui.NewSignal(false),
		Placed:         ui.NewSignal(false),
		Github:         ui.NewSignalFunc(ghView{}, nil),
		Phones:         ui.NewSignalFunc(phoneView{}, nil),
		Chats:          ui.NewSignalFunc(chatView{}, nil),
		E2B:            ui.NewSignalFunc(e2bView{}, nil),
		Machines:       ui.NewSignalFunc(machinesView{Probes: map[string]githubProbe{}}, nil),
		Inbox:          ui.NewSignalFunc(inboxView{}, nil),
		MCP:            ui.NewSignalFunc(mcpView{}, nil),
		E2BKey:         ui.NewSignal(""),
		ChatAllowDraft: ui.NewSignal(""),
		ChatToneDraft:  ui.NewSignal(""),
		ChatEditing:    ui.NewSignal(""),
		BotConfirm:     ui.NewSignalFunc[*chatBotConfirm](nil, nil),
		InboxNewName:   ui.NewSignal(""),
		InboxNewAgent:  ui.NewSignal(false),
		InboxNewOpen:   ui.NewSignal(false),
		InboxSecret:    ui.NewSignalFunc[*inboxCreated](nil, nil),
		InboxHookMade:  ui.NewSignalFunc[*webhookMade](nil, nil),
		InboxHookMode:  ui.NewSignal("github"),
	}
	models[app] = m
	m.watchBridge()
	return m
}

type botChoice struct {
	ID   string
	Name string
}

type chatBotConfirm struct {
	ChatID   string
	ChatName string
	FromTask string
	FromName string
	ToTask   string
	ToName   string
	Release  bool
}

type model struct {
	app     *state.App
	mu      sync.Mutex
	request func(context.Context, string, any, any) error
	post    func(func())

	loading map[string]bool
	pending map[string]bool

	ctx        *ui.Context
	started    bool
	flashAt    func()
	flashClear func()
	pollKind   string
	pollCancel func()

	Selected *ui.Signal[string]
	Flash    *ui.Signal[string]
	Late     *ui.Signal[bool]
	Placed   *ui.Signal[bool]

	Github   *ui.Signal[ghView]
	Phones   *ui.Signal[phoneView]
	Chats    *ui.Signal[chatView]
	E2B      *ui.Signal[e2bView]
	Machines *ui.Signal[machinesView]
	Inbox    *ui.Signal[inboxView]
	MCP      *ui.Signal[mcpView]

	E2BKey         *ui.Signal[string]
	ChatAllowDraft *ui.Signal[string]
	ChatToneDraft  *ui.Signal[string]
	ChatEditing    *ui.Signal[string]
	BotConfirm     *ui.Signal[*chatBotConfirm]
	InboxNewName   *ui.Signal[string]
	InboxNewAgent  *ui.Signal[bool]
	InboxNewOpen   *ui.Signal[bool]
	InboxSecret    *ui.Signal[*inboxCreated]
	InboxHookMade  *ui.Signal[*webhookMade]
	InboxHookMode  *ui.Signal[string]
}

func (m *model) ui(fn func()) {
	if m.post != nil {
		m.post(fn)
	} else {
		m.app.Post(fn)
	}
}

func (m *model) watchBridge() {
	client := m.app.Client
	client.On("connectors", func(json.RawMessage) {
		if m.app.Page.Peek() == "connectors" {
			m.loadChats()
		}
	})
	client.On("phones", func(json.RawMessage) {
		if m.app.Page.Peek() == "connectors" {
			m.loadPhones()
		}
	})
	client.On("tasks.patch", func(raw json.RawMessage) {
		if m.app.Page.Peek() != "connectors" || m.Selected.Peek() != "inbox" {
			return
		}
		var fields map[string]json.RawMessage
		if json.Unmarshal(raw, &fields) != nil {
			return
		}
		if v, ok := fields["inboxStamp"]; ok && string(v) != "null" {
			m.loadInbox()
		}
	})
	client.OnOpen(func() {
		if m.app.Page.Peek() == "connectors" {
			m.reloadAll()
		}
	})
}

func (m *model) call(op string, args any, out any, timeout time.Duration) error {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	return m.request(ctx, op, args, out)
}

func (m *model) outcome(op string, args any, timeout time.Duration) error {
	var raw json.RawMessage
	if err := m.call(op, args, &raw, timeout); err != nil {
		return err
	}
	var out struct {
		OK      *bool  `json:"ok"`
		Message string `json:"message"`
		Reason  string `json:"reason"`
	}
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &out)
	}
	if out.OK != nil && !*out.OK {
		if out.Message != "" {
			return errors.New(out.Message)
		}
		if out.Reason != "" {
			return errors.New(out.Reason)
		}
		return errors.New(i18n.Peek("connectors.unknownError"))
	}
	return nil
}

func errorText(err error) string {
	if err == nil {
		return ""
	}
	var api *bridge.APIError
	if errors.As(err, &api) {
		if api.Code == "NOT_CONNECTED" {
			return i18n.Peek("connectors.offline")
		}
		if api.Message != "" {
			return api.Message
		}
		return api.Code
	}
	return err.Error()
}

func (m *model) schedule(key string, work func()) {
	m.mu.Lock()
	if m.loading[key] {
		m.pending[key] = true
		m.mu.Unlock()
		return
	}
	m.loading[key] = true
	m.mu.Unlock()
	go func() {
		for {
			work()
			m.mu.Lock()
			if !m.pending[key] {
				m.loading[key] = false
				m.mu.Unlock()
				return
			}
			m.pending[key] = false
			m.mu.Unlock()
		}
	}()
}

func (m *model) afterStatus() {
	gh := m.Github.Peek()
	ph := m.Phones.Peek()
	ch := m.Chats.Peek()
	e2b := m.E2B.Peek()
	all := gh.Loaded && ph.Loaded && ch.Loaded && e2b.Loaded
	chatsOK := ch.Loaded && ch.Err == ""
	placed := all || (chatsOK && (m.Late.Peek() || (gh.Loaded && ph.Loaded && e2b.Loaded)))
	if placed != m.Placed.Peek() {
		m.Placed.Set(placed)
	}
	if all && m.Selected.Peek() == "" {
		m.Selected.Set(firstConnector(m.onMap()))
	}
}

func (m *model) loadGithub() {
	m.schedule("github", func() {
		var probe githubProbe
		err := m.call("github.status", map[string]any{}, &probe, 15*time.Second)
		m.ui(func() {
			m.updateGithub(func(v *ghView) {
				v.Loaded = true
				if err != nil {
					v.Err = errorText(err)
				} else {
					v.Err = ""
					v.Probe = probe
				}
			})
			m.afterStatus()
		})
	})
}

func (m *model) loadPhones() {
	m.schedule("phones", func() {
		var list phoneList
		err := m.call("phone.list", map[string]any{}, &list, 15*time.Second)
		m.ui(func() {
			m.updatePhones(func(v *phoneView) {
				v.Loaded = true
				if err != nil {
					v.Err = errorText(err)
				} else {
					v.Err = ""
					v.Phones = list.Phones
					v.Pushed = list.Pushed
				}
			})
			m.afterStatus()
		})
	})
}

func (m *model) loadChats() {
	m.schedule("chats", func() {
		var list chatList
		err := m.call("connectors.chat", map[string]any{}, &list, 15*time.Second)
		m.ui(func() {
			m.updateChats(func(v *chatView) {
				v.Loaded = true
				if err != nil {
					v.Err = errorText(err)
				} else {
					v.Err = ""
					v.Rows = list.Connectors
				}
			})
			m.afterStatus()
		})
	})
}

func (m *model) loadE2B() {
	m.schedule("e2b", func() {
		var status e2bStatus
		err := m.call("e2b.status", map[string]any{}, &status, 15*time.Second)
		m.ui(func() {
			m.updateE2B(func(v *e2bView) {
				v.Loaded = true
				if err != nil {
					v.Err = errorText(err)
				} else {
					v.Err = ""
					v.Status = status
				}
			})
			m.afterStatus()
		})
	})
}

func (m *model) loadMachines() {
	m.ui(func() { m.updateMachines(func(v *machinesView) { v.Refreshing = true }) })
	m.loadGithub()
	m.schedule("machines", func() {
		var list machinesList
		err := m.call("machines.list", map[string]any{}, &list, 15*time.Second)
		if err != nil {
			m.ui(func() {
				m.updateMachines(func(v *machinesView) {
					v.Loaded = true
					v.Err = errorText(err)
					v.Refreshing = false
				})
			})
			return
		}
		probes := map[string]githubProbe{}
		for _, row := range list.Machines {
			if row.State != "online" {
				continue
			}
			var probe githubProbe
			pErr := m.call("github.status", map[string]any{"machine": row.Alias}, &probe, 15*time.Second)
			if pErr != nil {
				probe = githubProbe{Reason: "failed", Message: errorText(pErr)}
			}
			probes[row.Alias] = probe
		}
		m.ui(func() {
			m.updateMachines(func(v *machinesView) {
				v.Loaded = true
				v.Err = ""
				v.Rows = list.Machines
				v.Probes = probes
				v.Refreshing = false
			})
		})
	})
}

func (m *model) loadInbox() {
	m.schedule("inbox", func() {
		var status inboxStatus
		err := m.call("inbox.status", map[string]any{}, &status, 15*time.Second)
		m.ui(func() {
			m.updateInbox(func(v *inboxView) {
				v.Loaded = true
				if err != nil {
					v.Err = errorText(err)
				} else {
					v.Err = ""
					v.Status = status
				}
			})
		})
	})
}

func (m *model) loadMCP() {
	m.schedule("mcp", func() {
		var status mcpStatus
		err := m.call("mcp.status", map[string]any{}, &status, 15*time.Second)
		m.ui(func() {
			m.updateMCP(func(v *mcpView) {
				v.Loaded = true
				if err != nil {
					v.Err = errorText(err)
				} else {
					v.Err = ""
					v.Status = status
				}
			})
		})
	})
}

func (m *model) loadAll() {
	m.loadGithub()
	m.loadPhones()
	m.loadChats()
	m.loadE2B()
}

func (m *model) refreshDetail(id string) {
	switch id {
	case "github":
		m.loadGithub()
	case "phone":
		m.loadPhones()
	case "lark", "weixin":
		m.loadChats()
	case "e2b":
		m.loadE2B()
	case "machines":
		m.loadMachines()
	case "inbox":
		m.loadInbox()
	case "mcp":
		m.loadMCP()
	}
}

func (m *model) reloadAll() {
	m.loadAll()
	if id := m.Selected.Peek(); id != "" {
		m.refreshDetail(id)
	}
}

func (m *model) mount() {
	m.ensureStarted()
	m.loadAll()
	if id := m.Selected.Peek(); id != "" {
		m.refreshDetail(id)
	}
}

func (m *model) ensureStarted() {
	if m.started {
		return
	}
	m.started = true
}

func (m *model) updateGithub(fn func(*ghView)) {
	v := m.Github.Peek()
	fn(&v)
	m.Github.Set(v)
}

func (m *model) updatePhones(fn func(*phoneView)) {
	v := m.Phones.Peek()
	fn(&v)
	m.Phones.Set(v)
}

func (m *model) updateChats(fn func(*chatView)) {
	v := m.Chats.Peek()
	fn(&v)
	m.Chats.Set(v)
}

func (m *model) updateE2B(fn func(*e2bView)) {
	v := m.E2B.Peek()
	fn(&v)
	m.E2B.Set(v)
}

func (m *model) updateMachines(fn func(*machinesView)) {
	v := m.Machines.Peek()
	if v.Probes == nil {
		v.Probes = map[string]githubProbe{}
	}
	fn(&v)
	m.Machines.Set(v)
}

func (m *model) updateInbox(fn func(*inboxView)) {
	v := m.Inbox.Peek()
	fn(&v)
	m.Inbox.Set(v)
}

func (m *model) updateMCP(fn func(*mcpView)) {
	v := m.MCP.Peek()
	fn(&v)
	m.MCP.Set(v)
}

func (m *model) chatsOK() bool {
	v := m.Chats.Peek()
	return v.Loaded && v.Err == ""
}

func (m *model) rows() []string {
	if !m.chatsOK() {
		return append([]string(nil), allRows...)
	}
	rows := m.Chats.Peek().Rows
	out := make([]string, 0, len(allRows))
	for _, id := range allRows {
		if id == "lark" || id == "weixin" {
			if chatRow(rows, id) == nil {
				continue
			}
		}
		out = append(out, id)
	}
	return out
}

func (m *model) onMap() map[string]*bool {
	on := map[string]*bool{}
	gh := m.Github.Peek()
	if gh.Loaded && gh.Err == "" && gh.Probe.Status != nil {
		on["github"] = new(gh.Probe.Status.Account != nil && *gh.Probe.Status.Account != "")
	}
	ph := m.Phones.Peek()
	if ph.Loaded && ph.Err == "" {
		on["phone"] = new(len(ph.Phones) > 0)
	}
	e2b := m.E2B.Peek()
	if e2b.Loaded && e2b.Err == "" {
		on["e2b"] = new(e2b.Status.Key != nil)
	}
	ch := m.Chats.Peek()
	if ch.Loaded && ch.Err == "" {
		for _, row := range ch.Rows {
			if row.ID == "lark" || row.ID == "weixin" {
				on[row.ID] = new(row.Connected)
			}
		}
	}
	return on
}

func (m *model) shown() string {
	rows := m.rows()
	selected := m.Selected.Peek()
	if selected != "" && containsString(rows, selected) {
		return selected
	}
	return "github"
}

func containsString(list []string, v string) bool {
	for _, item := range list {
		if item == v {
			return true
		}
	}
	return false
}

func (m *model) selectConnector(id string) {
	if !containsString(allRows, id) {
		return
	}
	m.Selected.Set(id)
	if id != "lark" && id != "weixin" {
		m.updateChats(func(v *chatView) { v.DisconnectID = "" })
	}
	m.ChatEditing.Set("")
	m.ChatAllowDraft.Set("")
	m.ChatToneDraft.Set("")
	m.BotConfirm.Set(nil)
	m.refreshDetail(id)
}

func (m *model) takeFocus(focus string) {
	if focus == "" {
		return
	}
	m.app.ConnectorFocus.Set("")
	target := connectorOf(focus)
	if target == "" {
		return
	}
	m.Selected.Set(target)
	m.ChatEditing.Set("")
	m.BotConfirm.Set(nil)
	m.refreshDetail(target)
	m.flash(target)
}

func (m *model) cancelFlash() {
	if m.flashAt != nil {
		m.flashAt()
		m.flashAt = nil
	}
	if m.flashClear != nil {
		m.flashClear()
		m.flashClear = nil
	}
}

func (m *model) flash(id string) {
	m.cancelFlash()
	m.Flash.Set("")
	if m.ctx == nil {
		m.Flash.Set(id)
		return
	}
	m.flashAt = m.ctx.After(1500*time.Millisecond, func() {
		m.flashAt = nil
		m.Flash.Set(id)
		m.flashClear = m.ctx.After(1800*time.Millisecond, func() {
			m.flashClear = nil
			if m.Flash.Peek() == id {
				m.Flash.Set("")
			}
		})
	})
}

func (m *model) setPoll(kind string, d time.Duration) {
	if m.pollKind == kind {
		return
	}
	m.cancelPoll()
	m.pollKind = kind
	if kind == "" || m.ctx == nil || d <= 0 {
		return
	}
	var arm func()
	arm = func() {
		m.pollCancel = m.ctx.After(d, func() {
			m.pollCancel = nil
			if m.pollKind != kind {
				return
			}
			switch {
			case strings.HasPrefix(kind, "phone"):
				m.loadPhones()
			case kind == "login2":
				m.loadGithub()
				for _, row := range m.Machines.Peek().Rows {
					if row.State == "online" {
						m.probeMachine(row.Alias)
					}
				}
			}
			if m.pollKind == kind {
				arm()
			}
		})
	}
	arm()
}

func (m *model) cancelPoll() {
	if m.pollCancel != nil {
		m.pollCancel()
		m.pollCancel = nil
	}
}

func (m *model) loginBusy() bool {
	if loginBusy(statusOf(m.Github.Peek().Probe)) {
		return true
	}
	for _, p := range m.Machines.Peek().Probes {
		if loginBusy(statusOf(p)) {
			return true
		}
	}
	return false
}

func statusOf(p githubProbe) *githubStatus { return p.Status }

func (m *model) loadStatusFor(id string) {
	switch id {
	case "github", "phone", "lark", "weixin", "e2b":
		m.refreshDetail(id)
	}
}

func (m *model) probeMachine(alias string) {
	go func() {
		var probe githubProbe
		err := m.call("github.status", map[string]any{"machine": alias}, &probe, 15*time.Second)
		if err != nil {
			probe = githubProbe{Reason: "failed", Message: errorText(err)}
		}
		m.ui(func() {
			m.updateMachines(func(v *machinesView) {
				v.Probes[alias] = probe
			})
		})
	}()
}

func (m *model) githubLogin() {
	if m.Github.Peek().Busy {
		return
	}
	m.updateGithub(func(v *ghView) { v.Busy = true; v.Error = "" })
	go func() {
		err := m.outcome("github.login", map[string]any{}, 20*time.Second)
		m.ui(func() {
			m.updateGithub(func(v *ghView) {
				v.Busy = false
				if err != nil {
					v.Error = errorText(err)
				}
			})
			m.loadGithub()
		})
	}()
}

func (m *model) githubCancel() {
	if m.Github.Peek().Busy {
		return
	}
	m.updateGithub(func(v *ghView) { v.Busy = true })
	go func() {
		err := m.outcome("github.login", map[string]any{"cancel": true}, 20*time.Second)
		m.ui(func() {
			m.updateGithub(func(v *ghView) {
				v.Busy = false
				if err != nil {
					v.Error = errorText(err)
				}
			})
			m.loadGithub()
		})
	}()
}

func (m *model) githubLogout() {
	if m.Github.Peek().Busy {
		return
	}
	m.updateGithub(func(v *ghView) { v.Busy = true; v.Error = ""; v.Confirming = false })
	go func() {
		err := m.outcome("github.logout", map[string]any{}, 20*time.Second)
		m.ui(func() {
			m.updateGithub(func(v *ghView) {
				v.Busy = false
				if err != nil {
					v.Error = errorText(err)
				}
			})
			m.loadGithub()
		})
	}()
}

func (m *model) machineSync(alias string) {
	if m.Machines.Peek().Busy != "" {
		return
	}
	m.updateMachines(func(v *machinesView) { v.Busy = "sync:" + alias; v.Error = ""; v.Notice = "" })
	go func() {
		err := m.outcome("github.sync", map[string]any{"machine": alias}, 30*time.Second)
		m.ui(func() {
			rove := ""
			if st := statusOf(m.Github.Peek().Probe); st != nil && st.Account != nil {
				rove = *st.Account
			}
			m.updateMachines(func(v *machinesView) {
				v.Busy = ""
				if err != nil {
					v.Error = errorText(err)
					return
				}
				v.Notice = fillT("connectors.githubMachineSynced", "machine", alias, "login", rove)
			})
			m.probeMachine(alias)
		})
	}()
}

func (m *model) machineLogin(alias string) {
	if m.Machines.Peek().Busy != "" {
		return
	}
	m.updateMachines(func(v *machinesView) { v.Busy = "login:" + alias; v.Error = "" })
	args := map[string]any{"machine": alias}
	go func() {
		err := m.outcome("github.login", args, 20*time.Second)
		m.ui(func() {
			m.updateMachines(func(v *machinesView) {
				v.Busy = ""
				if err != nil {
					v.Error = errorText(err)
				}
			})
			m.probeMachine(alias)
		})
	}()
}

func (m *model) machineCancel(alias string) {
	if m.Machines.Peek().Busy != "" {
		return
	}
	m.updateMachines(func(v *machinesView) { v.Busy = "cancel:" + alias })
	go func() {
		err := m.outcome("github.login", map[string]any{"machine": alias, "cancel": true}, 20*time.Second)
		m.ui(func() {
			m.updateMachines(func(v *machinesView) {
				v.Busy = ""
				if err != nil {
					v.Error = errorText(err)
				}
			})
			m.probeMachine(alias)
		})
	}()
}

func (m *model) phoneShowPair() {
	if m.Phones.Peek().Busy {
		return
	}
	m.updatePhones(func(v *phoneView) {
		v.Open = true
		v.Pairing = nil
		v.QR = nil
		v.Busy = true
		v.Error = ""
	})
	go func() {
		var pairing phonePairing
		err := m.call("phone.pair", map[string]any{}, &pairing, 30*time.Second)
		m.ui(func() {
			m.updatePhones(func(v *phoneView) {
				v.Busy = false
				if err != nil {
					v.Open = false
					v.Error = fillT("connectors.phoneFailed", "error", errorText(err))
					return
				}
				v.Error = ""
				v.Pairing = &pairing
				v.QR = makeQR(pairing.Link)
			})
			if err == nil {
				m.loadPhones()
			}
		})
	}()
}

func (m *model) phoneHidePair() {
	m.updatePhones(func(v *phoneView) {
		v.Open = false
		v.Pairing = nil
		v.QR = nil
		v.Error = ""
	})
}

func (m *model) phoneForget(device string) {
	if m.Phones.Peek().Busy {
		return
	}
	m.updatePhones(func(v *phoneView) { v.Busy = true; v.Error = ""; v.ConfirmDevice = "" })
	go func() {
		var reply struct {
			Forgotten bool `json:"forgotten"`
		}
		err := m.call("phone.forget", map[string]any{"device": device}, &reply, 20*time.Second)
		m.ui(func() {
			m.updatePhones(func(v *phoneView) {
				v.Busy = false
				if err != nil {
					v.Error = fillT("connectors.phoneForgetFailed", "error", errorText(err))
				}
			})
			m.loadPhones()
		})
	}()
}

func (m *model) chatConnect(id string) {
	if m.Chats.Peek().BusyID != "" {
		return
	}
	m.updateChats(func(v *chatView) { v.BusyID = id; v.Error = ""; v.Notice = "" })
	go func() {
		var raw json.RawMessage
		err := m.call("connectors.chatConnect", map[string]any{"id": id}, &raw, 30*time.Second)
		notice := ""
		if err == nil {
			var out struct {
				OK      *bool  `json:"ok"`
				Message string `json:"message"`
			}
			_ = json.Unmarshal(raw, &out)
			if out.OK != nil && !*out.OK {
				notice = out.Message
			}
		}
		m.ui(func() {
			m.updateChats(func(v *chatView) {
				v.BusyID = ""
				if err != nil {
					v.Error = errorText(err)
					return
				}
				v.Error = ""
				v.Notice = notice
			})
			m.loadChats()
		})
	}()
}

func (m *model) chatDisconnect(id string) {
	if m.Chats.Peek().BusyID != "" {
		return
	}
	m.updateChats(func(v *chatView) { v.BusyID = id; v.Error = ""; v.DisconnectID = "" })
	go func() {
		err := m.outcome("connectors.chatDisconnect", map[string]any{"id": id}, 20*time.Second)
		m.ui(func() {
			m.updateChats(func(v *chatView) {
				v.BusyID = ""
				v.DisconnectID = ""
				if err != nil {
					v.Error = errorText(err)
				}
			})
			m.loadChats()
		})
	}()
}

func (m *model) chatUpdate(id string, args map[string]any) {
	if m.Chats.Peek().BusyID != "" {
		return
	}
	payload := map[string]any{"id": id}
	for k, v := range args {
		payload[k] = v
	}
	m.updateChats(func(v *chatView) { v.BusyID = id; v.Error = ""; v.Notice = "" })
	go func() {
		err := m.outcome("connectors.chatUpdate", payload, 20*time.Second)
		m.ui(func() {
			m.updateChats(func(v *chatView) {
				v.BusyID = ""
				if err != nil {
					v.Error = errorText(err)
				}
			})
			m.loadChats()
		})
	}()
}

func (m *model) chatMove(id, toTask, toName, chatName string, release bool) {
	if release {
		m.updateChats(func(v *chatView) { v.BusyID = id; v.Error = ""; v.Notice = "" })
		m.BotConfirm.Set(nil)
		go func() {
			err := m.outcome("connectors.chatUpdate", map[string]any{"id": id, "botTaskId": nil}, 20*time.Second)
			m.ui(func() {
				m.updateChats(func(v *chatView) {
					v.BusyID = ""
					if err != nil {
						v.Error = fillT("connectors.chatHandoffFailed", "error", errorText(err))
						return
					}
					v.Notice = fillT("connectors.chatReleased", "name", chatName)
				})
				m.loadChats()
			})
		}()
		return
	}
	m.ChatEditing.Set("")
	m.updateChats(func(v *chatView) { v.BusyID = id; v.Error = ""; v.Notice = "" })
	m.BotConfirm.Set(nil)
	go func() {
		err := m.outcome("connectors.chatUpdate", map[string]any{"id": id, "botTaskId": toTask}, 20*time.Second)
		m.ui(func() {
			m.updateChats(func(v *chatView) {
				v.BusyID = ""
				if err != nil {
					v.Error = fillT("connectors.chatHandoffFailed", "error", errorText(err))
					return
				}
				v.Notice = fillT("connectors.chatMoved", "name", chatName, "to", toName)
			})
			m.loadChats()
		})
	}()
}

func (m *model) chatBots() []botChoice {
	out := make([]botChoice, 0, 8)
	for _, task := range m.app.Tasks.Peek() {
		if task.Connector != "bot" {
			continue
		}
		name := task.Name()
		if name == "" {
			name = task.ID
		}
		out = append(out, botChoice{ID: task.ID, Name: name})
	}
	return out
}

func (m *model) botName(id string) string {
	for _, task := range m.app.Tasks.Peek() {
		if task.ID == id {
			name := task.Name()
			if name != "" {
				return name
			}
		}
	}
	for _, row := range m.Chats.Peek().Rows {
		if row.BotTaskID == id && row.BotName != "" {
			return row.BotName
		}
	}
	return id
}

func (m *model) chatSetBot(id, taskID string) {
	rows := m.Chats.Peek().Rows
	row := chatRow(rows, id)
	if row == nil || (row.BotTaskID == taskID) {
		return
	}
	nameKey := "connectors.larkName"
	if id == "weixin" {
		nameKey = "connectors.weixinName"
	}
	chatName := i18n.Peek(nameKey)
	if row.BotTaskID == "" && taskID != "" {
		m.chatMove(id, taskID, m.botName(taskID), chatName, false)
		return
	}
	confirm := &chatBotConfirm{
		ChatID:   id,
		ChatName: chatName,
		FromTask: row.BotTaskID,
		FromName: row.BotName,
		ToTask:   taskID,
		Release:  taskID == "",
	}
	if confirm.FromName == "" && row.BotTaskID != "" {
		confirm.FromName = m.botName(row.BotTaskID)
	}
	if taskID != "" {
		confirm.ToName = m.botName(taskID)
	}
	m.BotConfirm.Set(confirm)
}

func (m *model) chatAddAllow(id, value string) {
	value = strings.TrimSpace(value)
	if value == "" {
		return
	}
	row := chatRow(m.Chats.Peek().Rows, id)
	if row == nil {
		return
	}
	for _, allow := range row.Allow {
		if allow == value {
			m.ChatEditing.Set("")
			m.ChatAllowDraft.Set("")
			return
		}
	}
	next := append(append([]string(nil), row.Allow...), value)
	m.ChatEditing.Set("")
	m.ChatAllowDraft.Set("")
	m.chatUpdate(id, map[string]any{"allow": next})
}

func (m *model) chatRemoveAllow(id, value string) {
	row := chatRow(m.Chats.Peek().Rows, id)
	if row == nil {
		return
	}
	next := make([]string, 0, len(row.Allow))
	for _, allow := range row.Allow {
		if allow != value {
			next = append(next, allow)
		}
	}
	m.chatUpdate(id, map[string]any{"allow": next})
}

func (m *model) chatSetTone(id, tone string) {
	tone = strings.TrimSpace(tone)
	row := chatRow(m.Chats.Peek().Rows, id)
	if row == nil || (row.Tone != nil && *row.Tone == tone) {
		m.ChatEditing.Set("")
		return
	}
	m.ChatEditing.Set("")
	m.chatUpdate(id, map[string]any{"tone": tone})
}

func (m *model) e2bConnect() {
	if m.E2B.Peek().Busy {
		return
	}
	key := strings.TrimSpace(m.E2BKey.Peek())
	if key == "" {
		return
	}
	m.updateE2B(func(v *e2bView) { v.Busy = true; v.Error = "" })
	go func() {
		var status e2bStatus
		err := m.call("e2b.connect", map[string]any{"apiKey": key}, &status, 30*time.Second)
		m.ui(func() {
			m.updateE2B(func(v *e2bView) {
				v.Busy = false
				if err != nil {
					v.Error = errorText(err)
					return
				}
				v.Error = ""
				v.Err = ""
				v.Loaded = true
				v.Status = status
			})
			if err == nil {
				m.E2BKey.Set("")
			}
			m.afterStatus()
		})
	}()
}

func (m *model) e2bGithub(allow bool) {
	if m.E2B.Peek().Busy {
		return
	}
	m.updateE2B(func(v *e2bView) { v.Busy = true; v.Error = "" })
	go func() {
		var status e2bStatus
		err := m.call("e2b.github", map[string]any{"allow": allow}, &status, 20*time.Second)
		m.ui(func() {
			m.updateE2B(func(v *e2bView) {
				v.Busy = false
				if err != nil {
					v.Error = errorText(err)
					return
				}
				v.Error = ""
				v.Status = status
			})
			m.afterStatus()
		})
	}()
}

func (m *model) e2bDisconnect() {
	if m.E2B.Peek().Busy {
		return
	}
	m.updateE2B(func(v *e2bView) { v.Busy = true; v.Error = ""; v.Confirming = false })
	go func() {
		var status e2bStatus
		err := m.call("e2b.disconnect", map[string]any{}, &status, 20*time.Second)
		m.ui(func() {
			m.updateE2B(func(v *e2bView) {
				v.Busy = false
				if err != nil {
					v.Error = errorText(err)
					return
				}
				v.Error = ""
				v.Status = status
			})
			m.loadE2B()
		})
	}()
}

func (m *model) inboxRotate() {
	if m.Inbox.Peek().Busy {
		return
	}
	m.updateInbox(func(v *inboxView) { v.Busy = true; v.Error = ""; v.Confirm = ""; v.Notice = "" })
	go func() {
		var addr inboxAddress
		err := m.call("inbox.rotate", map[string]any{}, &addr, 30*time.Second)
		m.ui(func() {
			m.updateInbox(func(v *inboxView) {
				v.Busy = false
				if err != nil {
					v.Error = errorText(err)
					return
				}
				v.Notice = i18n.Peek("connectors.inboxRotated")
			})
			m.loadInbox()
		})
	}()
}

func (m *model) inboxCreate() {
	name := strings.TrimSpace(m.InboxNewName.Peek())
	if name == "" || m.Inbox.Peek().Busy {
		return
	}
	args := map[string]any{"name": name}
	if m.InboxNewAgent.Peek() {
		args["agent"] = true
	}
	m.updateInbox(func(v *inboxView) { v.Busy = true; v.Error = "" })
	go func() {
		var created inboxCreated
		err := m.call("inbox.tokenAdd", args, &created, 30*time.Second)
		m.ui(func() {
			m.updateInbox(func(v *inboxView) {
				v.Busy = false
				if err != nil {
					v.Error = errorText(err)
					return
				}
				v.Error = ""
			})
			if err == nil {
				m.InboxSecret.Set(&created)
				m.InboxNewName.Set("")
				m.InboxNewOpen.Set(false)
				m.loadInbox()
			}
		})
	}()
}

func (m *model) inboxIssue(id string) {
	if m.Inbox.Peek().Busy {
		return
	}
	args := map[string]any{"id": id}
	for _, row := range m.Inbox.Peek().Status.Tokens {
		if row.ID == id && row.Pending {
			args["pending"] = true
			break
		}
	}
	m.updateInbox(func(v *inboxView) { v.Busy = true; v.Error = ""; v.Confirm = "" })
	go func() {
		var created inboxCreated
		err := m.call("inbox.tokenIssue", args, &created, 30*time.Second)
		m.ui(func() {
			m.updateInbox(func(v *inboxView) {
				v.Busy = false
				if err != nil {
					v.Error = errorText(err)
					return
				}
				v.Error = ""
			})
			if err == nil {
				m.InboxSecret.Set(&created)
			}
			m.loadInbox()
		})
	}()
}

func (m *model) inboxRevoke(id string) {
	if m.Inbox.Peek().Busy {
		return
	}
	m.updateInbox(func(v *inboxView) { v.Busy = true; v.Error = ""; v.Confirm = "" })
	go func() {
		var reply struct {
			Revoked bool `json:"revoked"`
		}
		err := m.call("inbox.tokenRevoke", map[string]any{"id": id}, &reply, 20*time.Second)
		m.ui(func() {
			m.updateInbox(func(v *inboxView) {
				v.Busy = false
				if err != nil {
					v.Error = errorText(err)
				}
			})
			m.loadInbox()
		})
	}()
}

func (m *model) inboxHook(id, op, mode string) {
	if m.Inbox.Peek().Busy {
		return
	}
	args := map[string]any{"id": id, "op": op}
	if mode != "" {
		args["mode"] = mode
	}
	m.updateInbox(func(v *inboxView) { v.Busy = true; v.Error = ""; v.Confirm = "" })
	go func() {
		var made webhookMade
		err := m.call("inbox.tokenWebhook", args, &made, 30*time.Second)
		m.ui(func() {
			m.updateInbox(func(v *inboxView) {
				v.Busy = false
				if err != nil {
					v.Error = errorText(err)
					return
				}
				v.Error = ""
			})
			if err == nil && op != "off" {
				m.InboxHookMade.Set(&made)
			}
			m.loadInbox()
		})
	}()
}

func (m *model) mcpConfigure(patch map[string]any) {
	if m.MCP.Peek().Busy {
		return
	}
	m.updateMCP(func(v *mcpView) { v.Busy = true; v.Error = ""; v.Notice = "" })
	go func() {
		var status mcpStatus
		err := m.call("mcp.configure", patch, &status, 20*time.Second)
		m.ui(func() {
			m.updateMCP(func(v *mcpView) {
				v.Busy = false
				if err != nil {
					v.Error = errorText(err)
					return
				}
				v.Error = ""
				v.Status = status
				if !status.Enabled {
					v.Token = ""
				}
			})
		})
	}()
}

func (m *model) mcpFetchToken() {
	if m.MCP.Peek().Busy {
		return
	}
	m.updateMCP(func(v *mcpView) { v.Busy = true; v.Error = "" })
	go func() {
		var reply mcpTokenReply
		err := m.call("mcp.token", map[string]any{}, &reply, 20*time.Second)
		m.ui(func() {
			m.updateMCP(func(v *mcpView) {
				v.Busy = false
				if err != nil {
					v.Error = errorText(err)
					return
				}
				v.Error = ""
				v.Token = reply.Token
			})
		})
	}()
}

func (m *model) mcpHideToken() {
	m.updateMCP(func(v *mcpView) { v.Token = "" })
}

func (m *model) mcpRotateToken() {
	if m.MCP.Peek().Busy {
		return
	}
	m.updateMCP(func(v *mcpView) { v.Busy = true; v.Error = ""; v.ConfirmRotate = false })
	go func() {
		var reply mcpTokenReply
		err := m.call("mcp.rotateToken", map[string]any{}, &reply, 20*time.Second)
		m.ui(func() {
			m.updateMCP(func(v *mcpView) {
				v.Busy = false
				if err != nil {
					v.Error = errorText(err)
					return
				}
				v.Error = ""
				v.Token = reply.Token
				v.Notice = i18n.Peek("connectors.mcpRotated")
			})
		})
	}()
}

func (m *model) copyText(text string) {
	if text == "" {
		return
	}
	if m.ctx != nil {
		m.ctx.WriteClipboard(text)
		m.ctx.AddToast(ui.Toast{Title: i18n.Peek("connectors.copied")})
	}
}

func (m *model) mcpCopyConfig() {
	status := m.MCP.Peek().Status
	if status.Enabled && m.MCP.Peek().Token == "" {
		if m.MCP.Peek().Busy {
			return
		}
		m.updateMCP(func(v *mcpView) { v.Busy = true; v.Error = "" })
		go func() {
			var reply mcpTokenReply
			err := m.call("mcp.token", map[string]any{}, &reply, 20*time.Second)
			m.ui(func() {
				m.updateMCP(func(v *mcpView) {
					v.Busy = false
					if err != nil {
						v.Error = errorText(err)
						return
					}
					v.Token = reply.Token
				})
				if err == nil {
					m.copyText(mcpConfigJSON(status, reply.Token))
				}
			})
		}()
		return
	}
	m.copyText(mcpConfigJSON(status, m.MCP.Peek().Token))
}

func mcpConfigJSON(status mcpStatus, token string) string {
	if status.Enabled && status.EndpointURL != nil && *status.EndpointURL != "" {
		if token == "" {
			token = "<YOUR_ROVE_MCP_TOKEN>"
		}
		payload := map[string]any{
			"mcpServers": map[string]any{
				"rove": map[string]any{
					"type": "http",
					"url":  *status.EndpointURL,
					"headers": map[string]any{
						"Authorization": "Bearer " + token,
					},
				},
			},
		}
		raw, _ := json.MarshalIndent(payload, "", "  ")
		return string(raw)
	}
	args := []string{"mcp"}
	if status.Mode != "full" {
		args = []string{"mcp", "serve", "--mode", status.Mode}
	}
	payload := map[string]any{
		"mcpServers": map[string]any{
			"rove": map[string]any{"command": "rove", "args": args},
		},
	}
	raw, _ := json.MarshalIndent(payload, "", "  ")
	return string(raw)
}
