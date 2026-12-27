package settings

import (
	"context"
	"maps"
	"rove-native/internal/kit"
	"strconv"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

const (
	machineConnectTimeout = 15 * time.Minute
	machineCallTimeout    = 2 * time.Minute
	machineListEvery      = 10 * time.Second
	sshHostsShown         = 12
)

type machineRow struct {
	Alias       string `json:"alias"`
	HostLabel   string `json:"hostLabel"`
	Address     string `json:"address"`
	State       string `json:"state"`
	Version     string `json:"version"`
	Reason      string `json:"reason"`
	Behind      bool   `json:"behind"`
	Sandbox     bool   `json:"sandbox"`
	CloseFailed string `json:"closeFailed"`
}

func (r machineRow) name() string { return firstNonEmpty(r.HostLabel, r.Alias) }

type machinesReply struct {
	Machines  []machineRow `json:"machines"`
	Sandboxes []string     `json:"sandboxes"`
}

type sshHost struct {
	Host    string `json:"host"`
	Address string `json:"address"`
}

type sshHostsReply struct {
	Hosts []sshHost `json:"hosts"`
}

type remoteRepo struct {
	ID        string   `json:"id"`
	Primary   string   `json:"primary"`
	Checkouts []string `json:"checkouts"`
}

func (r remoteRepo) path() string {
	if r.Primary == "" && len(r.Checkouts) > 0 {
		return r.Checkouts[0]
	}
	return r.Primary
}

type remoteReposReply struct {
	Repos   []remoteRepo `json:"repos"`
	Reason  string       `json:"reason"`
	Message string       `json:"message"`
}

type connectStep struct {
	Step         string   `json:"step"`
	Alias        string   `json:"alias"`
	Already      bool     `json:"already"`
	Target       string   `json:"target"`
	Fingerprints []string `json:"fingerprints"`
	Reason       string   `json:"reason"`
	Fix          *struct {
		ID   string `json:"id"`
		Runs string `json:"runs"`
	} `json:"fix"`
	Command *struct {
		On   string `json:"on"`
		Text string `json:"text"`
	} `json:"command"`
	Detail string `json:"detail"`
}

type connectView struct {
	at    string
	doing string
	step  *connectStep
	err   string
}

func (v connectView) active() bool { return v != connectView{} }
func (v connectView) added() bool  { return v.step != nil && v.step.Step == "added" }

type connector struct {
	m     *machinesModel
	view  *ui.Signal[connectView]
	asked map[string]any
}

func (c *connector) send(doing, at string, args map[string]any) {
	if c.view.Peek().doing != "" {
		return
	}
	c.asked = args
	c.view.Set(connectView{at: at, doing: doing})
	step := &connectStep{}
	c.m.call("machines.add", args, step, machineConnectTimeout, func(err error) {
		if err != nil {
			c.view.Set(connectView{at: at, err: errorText(err)})
			return
		}
		if step.Step == "added" {
			c.m.load.reload()
			c.m.hosts.reload()
		}
		c.view.Set(connectView{at: at, step: step})
	})
}

func (c *connector) next(doing, key string, value any) {
	args := maps.Clone(c.asked)
	delete(args, "trust")
	delete(args, "fix")
	if key != "" {
		args[key] = value
	}
	c.send(doing, c.view.Peek().at, args)
}

func (c *connector) again()           { c.next("check", "", nil) }
func (c *connector) fix(id string)    { c.next(id, "fix", id) }
func (c *connector) trust(p []string) { c.next("trust", "trust", p) }

func (c *connector) busy() bool { return c.view.Get().doing != "" }

func (c *connector) clear() {
	if c.view.Peek().doing == "" {
		c.view.Set(connectView{})
	}
}

type machineWork struct {
	alias    string
	connect  *connector
	updating *ui.Signal[bool]
	note     *ui.Signal[string]
	closing  *ui.Signal[string]
	managing *ui.Signal[string]
	shown    *ui.Signal[string]
	rename   *ui.Signal[string]
	busy     *ui.Signal[bool]
	err      *ui.Signal[string]
	repos    *loader[remoteReposReply]
}

type machinesModel struct {
	app         *state.App
	ctx         *ui.Context
	open        *ui.Signal[bool]
	load        *loader[machinesReply]
	hosts       *loader[sshHostsReply]
	adding      *ui.Signal[bool]
	address     *ui.Signal[string]
	add         *connector
	sandboxBusy *ui.Signal[bool]
	sandboxNote *ui.Signal[string]
	work        map[string]*machineWork
}

var machinesModels perApp[machinesModel]

func machinesFor(app *state.App) *machinesModel {
	return machinesModels.of(app, func() *machinesModel {
		m := &machinesModel{
			app:         app,
			open:        ui.NewSignal(false),
			load:        newLoader[machinesReply](app, "machines.list", nil),
			hosts:       newLoader[sshHostsReply](app, "machines.hosts", nil),
			adding:      ui.NewSignal(false),
			address:     ui.NewSignal(""),
			sandboxBusy: ui.NewSignal(false),
			sandboxNote: ui.NewSignal(""),
			work:        map[string]*machineWork{},
		}
		m.add = m.newConnector()
		return m
	})
}

func (m *machinesModel) newConnector() *connector {
	return &connector{m: m, view: ui.NewSignal(connectView{})}
}

func (m *machinesModel) call(op string, args map[string]any, out any, timeout time.Duration, done func(err error)) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), timeout)
		defer cancel()
		err := m.app.Client.Request(ctx, op, args, out)
		m.app.Post(func() { done(err) })
	}()
}

func (m *machinesModel) workFor(alias string) *machineWork {
	if w := m.work[alias]; w != nil {
		return w
	}
	w := &machineWork{
		alias:    alias,
		connect:  m.newConnector(),
		updating: ui.NewSignal(false),
		note:     ui.NewSignal(""),
		closing:  ui.NewSignal(""),
		managing: ui.NewSignal(""),
		shown:    ui.NewSignal(""),
		rename:   ui.NewSignal(""),
		busy:     ui.NewSignal(false),
		err:      ui.NewSignal(""),
		repos:    newLoader[remoteReposReply](m.app, "machines.repos", map[string]any{"machine": alias}),
	}
	m.work[alias] = w
	return w
}

func (m *machinesModel) show() {
	m.load.visit()
	m.hosts.visit()
	m.add.clear()
	m.adding.Set(m.address.Peek() != "" || m.add.view.Peek().active())
	if !m.sandboxBusy.Peek() {
		m.sandboxNote.Set("")
	}
	for _, w := range m.work {
		w.connect.clear()
		w.shown.Set("")
		if !w.updating.Peek() {
			w.note.Set("")
		}
		if w.closing.Peek() == "ask" {
			w.closing.Set("")
		}
		if w.managing.Peek() == "remove" && !w.busy.Peek() {
			w.stopManaging()
		}
	}
	m.open.Set(true)
}

func (m *machinesModel) row(alias string) machineRow {
	for _, row := range m.load.data.Get().Machines {
		if row.Alias == alias {
			return row
		}
	}
	return machineRow{Alias: alias}
}

func (m *machinesModel) aliases() []string {
	rows := m.load.data.Get().Machines
	out := make([]string, len(rows))
	for i, row := range rows {
		out[i] = row.Alias
	}
	return out
}

func (m *machinesModel) toast(message string) {
	if m.ctx != nil {
		m.ctx.AddToast(ui.Toast{Title: message})
	}
}

func (m *machinesModel) start(alias string) {
	m.open.Set(false)
	feature.OpenNewSession(m.app, state.NewSessionSeed{Machine: alias})
}

func (m *machinesModel) newSandbox() {
	if m.sandboxBusy.Peek() {
		return
	}
	m.sandboxBusy.Set(true)
	m.sandboxNote.Set(i18n.Peek("machines.openingSandbox"))
	m.call("machines.sandboxNew", map[string]any{"provider": "e2b"}, nil, machineConnectTimeout, func(err error) {
		m.sandboxBusy.Set(false)
		if err != nil {
			m.sandboxNote.Set(tfp("machines.sandboxFailed", "message", errorText(err)))
			return
		}
		m.sandboxNote.Set("")
		m.load.reload()
	})
}

func (m *machinesModel) update(w *machineWork) {
	if w.updating.Peek() {
		return
	}
	w.updating.Set(true)
	w.note.Set("")
	var out struct {
		OK      bool   `json:"ok"`
		Message string `json:"message"`
		Result  struct {
			From    string `json:"from"`
			To      string `json:"to"`
			Changed bool   `json:"changed"`
		} `json:"result"`
	}
	m.call("machines.update", map[string]any{"machine": w.alias}, &out, machineConnectTimeout, func(err error) {
		w.updating.Set(false)
		switch {
		case err != nil:
			w.note.Set(tfp("machines.updateFailed", "message", errorText(err)))
		case !out.OK:
			w.note.Set(tfp("machines.updateFailed", "message", out.Message))
		default:
			key := "machines.upToDate"
			if out.Result.Changed {
				key = "machines.updated"
			}
			w.note.Set(tfp(key, "from", firstNonEmpty(out.Result.From, "?"), "to", firstNonEmpty(out.Result.To, "?")))
			m.load.reload()
		}
	})
}

func (m *machinesModel) closeSandbox(w *machineWork) {
	if w.closing.Peek() == "busy" {
		return
	}
	w.closing.Set("busy")
	m.call("machines.sandboxClose", map[string]any{"machine": w.alias}, nil, machineCallTimeout, func(err error) {
		if err != nil {
			w.closing.Set("")
			w.note.Set(tfp("machines.closeFailed", "message", errorText(err)))
			return
		}
		delete(m.work, w.alias)
		m.load.reload()
	})
}

func (w *machineWork) manage(what string, row machineRow) {
	if w.busy.Peek() {
		return
	}
	w.err.Set("")
	w.rename.Set(row.name())
	w.managing.Set(what)
}

func (w *machineWork) stopManaging() {
	w.managing.Set("")
	w.err.Set("")
}

func (m *machinesModel) saveName(w *machineWork) {
	if w.busy.Peek() {
		return
	}
	w.busy.Set(true)
	args := map[string]any{"machine": w.alias, "name": strings.TrimSpace(w.rename.Peek())}
	m.call("machines.rename", args, nil, machineCallTimeout, func(err error) {
		w.busy.Set(false)
		if err != nil {
			w.err.Set(tfp("machines.renameFailed", "message", errorText(err)))
			return
		}
		w.stopManaging()
		m.load.reload()
	})
}

func (m *machinesModel) remove(w *machineWork, name string) {
	if w.busy.Peek() {
		return
	}
	w.busy.Set(true)
	w.err.Set("")
	var out struct {
		ToldHost *bool `json:"toldHost"`
	}
	m.call("machines.remove", map[string]any{"machine": w.alias}, &out, machineCallTimeout, func(err error) {
		w.busy.Set(false)
		if err != nil {
			w.err.Set(tfp("machines.removeFailed", "message", errorText(err)))
			return
		}
		key := "machines.removed"
		if out.ToldHost != nil && !*out.ToldHost {
			key = "machines.removedUntold"
		}
		kit.Toast(m.ctx, "error", tfp(key, "machine", name))
		w.stopManaging()
		delete(m.work, w.alias)
		m.load.reload()
		m.hosts.reload()
	})
}

func (m *machinesModel) removalBody(alias, name string) string {
	there, files := 0, 0
	for _, task := range m.app.Payload.Get().Tasks {
		if task.Machine != nil && task.Machine.ID == alias {
			there++
		}
		if task.WorkspaceOn == alias {
			files++
		}
	}
	lines := []string{tf("machines.removeBody", "machine", name)}
	for _, line := range []struct {
		key   string
		count int
	}{{"machines.removeThere", there}, {"machines.removeFiles", files}} {
		switch line.count {
		case 0:
		case 1:
			lines = append(lines, i18n.T(line.key+"One"))
		default:
			lines = append(lines, tf(line.key, "count", strconv.Itoa(line.count)))
		}
	}
	return strings.Join(lines, " ")
}
