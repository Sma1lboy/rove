package mods

import (
	"context"
	"errors"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	shared "rove-native/internal/mods"
	"rove-native/internal/state"
)

var models = map[*state.App]*Model{}

func modelFor(app *state.App) *Model {
	if m, ok := models[app]; ok {
		return m
	}
	m := &Model{
		app:          app,
		request:      app.Client.Request,
		post:         app.Post,
		loading:      map[string]bool{},
		pending:      map[string]bool{},
		Plugins:      ui.NewSignalFunc(pluginsState{}, nil),
		Builtins:     ui.NewSignalFunc(builtinsState{}, nil),
		Market:       ui.NewSignalFunc(marketState{}, nil),
		Tab:          ui.NewSignal(""),
		Featured:     ui.NewSignal(""),
		BusyAction:   ui.NewSignal(""),
		Err:          ui.NewSignal(""),
		Notice:       ui.NewSignal(""),
		InstallSpec:  ui.NewSignal(""),
		InstallOpen:  ui.NewSignal(false),
		RemoveOpen:   ui.NewSignal(false),
		RemoveID:     ui.NewSignal(""),
		RemoveName:   ui.NewSignal(""),
		RemoveLinked: ui.NewSignal(false),
		Drafts:       map[string]*ui.Signal[string]{},
	}
	models[app] = m
	app.Client.OnOpen(func() {
		if app.Page.Peek() == "mods" {
			m.loadAll()
		}
	})
	return m
}

type pluginsState struct {
	Loaded bool
	Rows   []shared.Row
	Err    string
}

type builtinsState struct {
	Loaded bool
	Rows   []shared.Builtin
	Err    string
}

type marketState struct {
	Loaded  bool
	Offline bool
	Entries []shared.MarketEntry
	Err     string
}

type Model struct {
	app     *state.App
	mu      sync.Mutex
	request func(context.Context, string, any, any) error
	post    func(func())

	loading map[string]bool
	pending map[string]bool
	started bool

	Plugins  *ui.Signal[pluginsState]
	Builtins *ui.Signal[builtinsState]
	Market   *ui.Signal[marketState]

	Tab          *ui.Signal[string]
	Featured     *ui.Signal[string]
	BusyAction   *ui.Signal[string]
	Err          *ui.Signal[string]
	Notice       *ui.Signal[string]
	InstallSpec  *ui.Signal[string]
	InstallOpen  *ui.Signal[bool]
	RemoveOpen   *ui.Signal[bool]
	RemoveID     *ui.Signal[string]
	RemoveName   *ui.Signal[string]
	RemoveLinked *ui.Signal[bool]

	Drafts map[string]*ui.Signal[string]
}

func (m *Model) ui(fn func()) {
	if m.post != nil {
		m.post(fn)
	} else {
		m.app.Post(fn)
	}
}

func (m *Model) schedule(key string, work func()) {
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

func errorText(err error) string {
	if err == nil {
		return ""
	}
	var api *bridge.APIError
	if errors.As(err, &api) {
		if api.Code == "NOT_CONNECTED" {
			return i18n.Peek("mods.offline")
		}
		if api.Message != "" {
			return api.Message
		}
		return api.Code
	}
	return err.Error()
}

func (m *Model) loadPlugins() {
	m.schedule("plugins", func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		rep, err := shared.FetchPlugins(ctx, shared.RequestFunc(m.request))
		cancel()
		m.ui(func() {
			m.updatePlugins(func(v *pluginsState) {
				v.Loaded = true
				if err != nil {
					v.Err = errorText(err)
				} else {
					v.Err = ""
					v.Rows = rep.Plugins
				}
			})
		})
	})
}

func (m *Model) loadBuiltins() {
	m.schedule("builtins", func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		rep, err := shared.FetchBuiltins(ctx, shared.RequestFunc(m.request))
		cancel()
		m.ui(func() {
			m.updateBuiltins(func(v *builtinsState) {
				v.Loaded = true
				if err != nil {
					v.Err = errorText(err)
				} else {
					v.Err = ""
					v.Rows = rep.Mods
				}
			})
		})
	})
}

func (m *Model) loadMarket() {
	m.schedule("market", func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		rep, err := shared.FetchMarket(ctx, shared.RequestFunc(m.request))
		cancel()
		m.ui(func() {
			m.updateMarket(func(v *marketState) {
				v.Loaded = true
				if err != nil {
					v.Err = errorText(err)
				} else {
					v.Err = ""
					v.Offline = rep.Offline
					v.Entries = rep.Entries
				}
			})
		})
	})
}

func (m *Model) loadAll() {
	m.loadPlugins()
	m.loadBuiltins()
	m.loadMarket()
}

func (m *Model) mount() {
	m.started = true
	m.loadAll()
}

func (m *Model) updatePlugins(fn func(*pluginsState)) {
	v := m.Plugins.Peek()
	fn(&v)
	m.Plugins.Set(v)
}

func (m *Model) updateBuiltins(fn func(*builtinsState)) {
	v := m.Builtins.Peek()
	fn(&v)
	m.Builtins.Set(v)
}

func (m *Model) updateMarket(fn func(*marketState)) {
	v := m.Market.Peek()
	fn(&v)
	m.Market.Set(v)
}

func (m *Model) activeTab() string {
	if chosen := m.Tab.Peek(); chosen != "" {
		return chosen
	}
	plugins := m.Plugins.Peek()
	if plugins.Loaded && len(plugins.Rows) == 0 {
		return "market"
	}
	return "installed"
}

func (m *Model) busy() bool {
	return m.BusyAction.Peek() != ""
}

func (m *Model) busyName() string {
	return m.BusyAction.Peek()
}

func (m *Model) setTab(tab string) {
	m.Tab.Set(tab)
}

func (m *Model) showFeature(id string) {
	m.Featured.Set(id)
	m.Tab.Set("market")
}

func (m *Model) refresh() {
	m.loadAll()
}

func (m *Model) openInstall(spec string) {
	m.InstallSpec.Set(strings.TrimSpace(spec))
	m.InstallOpen.Set(true)
	m.Err.Set("")
}

func (m *Model) cancelInstall() {
	m.InstallOpen.Set(false)
}

func (m *Model) requestRemove(row shared.Row) {
	m.RemoveID.Set(row.ID)
	m.RemoveName.Set(shared.DisplayName(row))
	m.RemoveLinked.Set(row.Linked)
	m.RemoveOpen.Set(true)
	m.Err.Set("")
}

func (m *Model) cancelRemove() {
	m.RemoveOpen.Set(false)
}

func (m *Model) setEnabled(row shared.Row, enabled bool) {
	if m.busy() {
		return
	}
	key := "enable:" + row.ID
	m.BusyAction.Set(key)
	m.Err.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		err := shared.SetEnabled(ctx, shared.RequestFunc(m.request), row.ID, enabled)
		cancel()
		m.ui(func() {
			m.BusyAction.Set("")
			if err != nil {
				m.Err.Set(errorText(err))
			}
			m.loadPlugins()
		})
	}()
}

func (m *Model) setBuiltin(row shared.Builtin, installed bool) {
	if m.busy() {
		return
	}
	key := "builtin:" + row.ID
	m.BusyAction.Set(key)
	m.Err.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		err := shared.SetBuiltinInstalled(ctx, shared.RequestFunc(m.request), row.ID, installed)
		cancel()
		m.ui(func() {
			m.BusyAction.Set("")
			if err != nil {
				m.Err.Set(errorText(err))
			}
			m.loadBuiltins()
		})
	}()
}

func (m *Model) install(spec string) {
	spec = strings.TrimSpace(spec)
	if !shared.ValidSpec(spec) {
		m.Err.Set(shared.SpecInvalid())
		return
	}
	if m.busy() {
		return
	}
	key := "install:" + spec
	m.BusyAction.Set(key)
	m.Err.Set("")
	m.Notice.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 200*time.Second)
		err := shared.Install(ctx, shared.RequestFunc(m.request), spec)
		cancel()
		m.ui(func() {
			m.BusyAction.Set("")
			if err != nil {
				m.Err.Set(errorText(err))
			} else {
				m.InstallOpen.Set(false)
				m.InstallSpec.Set("")
				m.Notice.Set(tf("mods.notice.installed", "spec", spec))
			}
			m.loadPlugins()
			m.loadBuiltins()
			m.loadMarket()
		})
	}()
}

func (m *Model) remove(row shared.Row) {
	if m.busy() {
		return
	}
	key := "remove:" + row.ID
	name := shared.DisplayName(row)
	m.BusyAction.Set(key)
	m.Err.Set("")
	m.Notice.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		err := shared.Remove(ctx, shared.RequestFunc(m.request), row.ID)
		cancel()
		m.ui(func() {
			m.BusyAction.Set("")
			if err != nil {
				m.Err.Set(errorText(err))
			} else {
				m.RemoveOpen.Set(false)
				m.Notice.Set(tf("mods.notice.removed", "name", name))
			}
			m.loadPlugins()
			m.loadBuiltins()
			m.loadMarket()
		})
	}()
}

func (m *Model) sendControl(op string, args map[string]any) {
	m.Err.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		err := m.request(ctx, op, args, nil)
		cancel()
		m.ui(func() {
			if err != nil {
				m.Err.Set(tf("mods.pane.pressFailed", "reason", errorText(err)))
			}
		})
	}()
}

func (m *Model) press(plugin, pane, key string) {
	m.sendControl("mod.press", map[string]any{"plugin": plugin, "pane": pane, "key": key})
}

func (m *Model) submit(plugin, pane, key, value string) {
	m.sendControl("mod.submit", map[string]any{"plugin": plugin, "pane": pane, "key": key, "value": value})
}

func (m *Model) draft(plugin, pane, key, initial string) *ui.Signal[string] {
	id := plugin + "/" + pane + "/" + key
	if sig, ok := m.Drafts[id]; ok {
		return sig
	}
	sig := ui.NewSignal(initial)
	m.Drafts[id] = sig
	return sig
}

func (m *Model) focusPanes() []shared.Pane {
	focus := m.app.ModFocus.Peek()
	if focus == "" {
		return nil
	}
	var out []shared.Pane
	for _, pane := range m.app.Mods.Peek() {
		if pane.Plugin == focus {
			out = append(out, pane)
		}
	}
	return out
}

type paneOwner struct {
	Plugin string
	Name   string
	Count  int
}

func (m *Model) paneOwners() []paneOwner {
	seen := map[string]int{}
	order := make([]paneOwner, 0, 4)
	for _, pane := range m.app.Mods.Peek() {
		if idx, ok := seen[pane.Plugin]; ok {
			order[idx].Count++
			continue
		}
		seen[pane.Plugin] = len(order)
		order = append(order, paneOwner{Plugin: pane.Plugin, Name: pane.Name, Count: 1})
	}
	for i := range order {
		if order[i].Name == "" {
			order[i].Name = order[i].Plugin
		}
	}
	return order
}
