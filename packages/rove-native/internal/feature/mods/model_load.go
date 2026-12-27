package mods

import (
	"context"
	"time"

	"rove-native/internal/kit"
	shared "rove-native/internal/modshared"
)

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

func (m *Model) loadPlugins() {
	m.schedule("plugins", func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		rep, err := shared.FetchPlugins(ctx, shared.RequestFunc(m.request))
		cancel()
		m.ui(func() {
			m.updatePlugins(func(v *pluginsState) {
				v.Loaded = true
				if err != nil {
					v.Err = kit.ErrorText(err)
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
					v.Err = kit.ErrorText(err)
				} else {
					v.Err = ""
					v.Rows = rep.Mods
				}
			})
			if err != nil {
				return
			}
			next := make(map[string]bool, len(rep.Mods))
			for _, mod := range rep.Mods {
				next[mod.ID] = mod.Installed
			}
			m.app.Mods.Set(next)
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
					v.Err = kit.ErrorText(err)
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

func (m *Model) updateWidgets(fn func(*widgetsState)) {
	v := m.Widgets.Peek()
	fn(&v)
	m.Widgets.Set(v)
}

func (m *Model) loadWidgets() {
	m.schedule("widgets", func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		var reply shared.WidgetsReply
		err := m.request(ctx, "widgets.subscribe", map[string]any{"app": false, "preview": true}, &reply)
		cancel()
		m.ui(func() {
			m.updateWidgets(func(w *widgetsState) {
				w.Loaded = true
				if err != nil {
					w.Err = kit.ErrorText(err)
				} else {
					w.Err = ""
					w.Rows = reply.Widgets
				}
			})
		})
	})
}

func (m *Model) refresh() {
	m.loadAll()
}
