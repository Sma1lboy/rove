package contextview

import (
	"errors"
	"reflect"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/meter"
	"rove-native/internal/state"
)

const (
	pollEvery     = 10 * time.Second
	probedTTL     = 15 * time.Second
	recheckEvery  = 2 * time.Second
	probeRechecks = 20
)

type phase int

const (
	loading phase = iota
	ready
	failed
)

type load struct {
	phase   phase
	session string
	// meter is the reading when ready, the remembered one while loading.
	meter *meter.Meter
	err   string
}

type panelKey struct {
	task, tab     string
	known, active bool
	open          bool
	hello         any
}

type controller struct {
	app     *state.App
	st      *store
	c       *ui.Context
	visible func() bool

	load    *ui.Signal[load]
	probing *ui.Signal[bool]

	key     panelKey
	gen     int
	live    bool
	poll    func()
	recheck func()
}

func view(app *state.App, r *feature.Registry, hooks Hooks) {
	win := mygo.CurrentWindow()
	p := &controller{
		app: app,
		st:  storeFor(app),
		c:   ui.Current(),
		visible: func() bool {
			return win == nil || (win.IsVisible() && !win.IsMinimized())
		},
		load:    ui.NewSignalFunc(load{}, func(a, b load) bool { return reflect.DeepEqual(a, b) }),
		probing: ui.NewSignal(false),
	}
	ui.Watch(func() panelKey {
		conn := app.Conn.Get()
		page := app.Page.Get()
		key := panelKey{
			task:   app.Selected.Get(),
			active: app.RightPanel.Get() == "context" && (page == "" || page == r.DefaultPage()),
			open:   conn.Status == state.Open,
			hello:  conn.Hello,
		}
		if key.task != "" {
			key.tab, key.known = hooks.EngineTab(app, r, key.task)
		}
		return key
	}, func(key, _ panelKey) { p.sync(key) })
	ui.OnCleanup(p.stop)
	if win != nil {
		shown := func() {
			app.Post(func() {
				if p.live {
					p.probe()
				}
			})
		}
		ui.OnCleanup(win.OnShow(shown))
		ui.OnCleanup(win.OnRestore(shown))
	}
	body(app, p)
}

func (p *controller) stop() {
	p.gen++
	p.live = false
	if p.poll != nil {
		p.poll()
		p.poll = nil
	}
	if p.recheck != nil {
		p.recheck()
		p.recheck = nil
	}
	p.probing.Set(false)
}

func (p *controller) sync(key panelKey) {
	p.stop()
	p.key = key
	session := key.task + "::" + key.tab
	// A session change replaces the reading even while nothing can be asked.
	if p.load.Peek().session != session {
		next := load{session: session}
		if c, ok := p.st.find(session); ok {
			next.phase, next.meter = ready, c.meter
		} else if key.tab != "" {
			next.meter = p.st.keptMeter(key.task + "/" + key.tab)
		}
		p.load.Set(next)
	}
	if !key.active || !key.open || !key.known {
		return
	}
	if key.tab == "" {
		p.load.Set(load{phase: ready, session: session})
		return
	}
	p.live = true
	p.read()
	p.schedulePoll()
}

func (p *controller) schedulePoll() {
	p.poll = p.c.After(pollEvery, func() {
		p.probe()
		p.schedulePoll()
	})
}

// read is the quick unprobed reading a newly shown session starts with.
func (p *controller) read() {
	gen, key, session := p.gen, p.key, p.load.Peek().session
	go func() {
		reply, err := p.st.usage(key.task, key.tab, false)
		p.app.Post(func() {
			if err != nil {
				p.fail(gen, err)
				return
			}
			p.apply(gen, session, key, reply.Meter, false)
			if gen != p.gen {
				return
			}
			last, _ := p.st.find(session)
			if !meter.Detailed(reply.Meter) && time.Since(last.probedAt) >= probedTTL {
				p.probe()
			}
		})
	}()
}

func (p *controller) probe() {
	if !p.live || p.probing.Peek() || !p.visible() {
		return
	}
	p.probing.Set(true)
	p.ask(0)
}

func (p *controller) ask(asked int) {
	gen, key, session := p.gen, p.key, p.load.Peek().session
	go func() {
		reply, err := p.st.usage(key.task, key.tab, true)
		p.app.Post(func() {
			if err != nil {
				p.fail(gen, err)
			} else if gen == p.gen && reply.Probing && asked < probeRechecks {
				p.recheck = p.c.After(recheckEvery, func() {
					if p.visible() {
						p.ask(asked + 1)
					} else {
						p.probing.Set(false)
					}
				})
				return
			} else if !reply.Probing || asked >= probeRechecks {
				p.apply(gen, session, key, reply.Meter, true)
			}
			if gen == p.gen {
				p.probing.Set(false)
			}
		})
	}()
}

// apply records a reading under its own session and shows it only if the
// panel still asks for that session.
func (p *controller) apply(gen int, session string, key panelKey, m *meter.Meter, probed bool) {
	if known, ok := p.st.find(session); probed && ok && known.meter != nil && meter.LosesBreakdown(m, known.meter) {
		m = known.meter
	}
	p.st.remember(session, m, probed)
	p.st.keep(key.task+"/"+key.tab, m)
	if gen == p.gen {
		p.load.Set(load{phase: ready, session: session, meter: m})
	}
}

func (p *controller) fail(gen int, err error) {
	if gen == p.gen && p.load.Peek().phase != ready {
		text := err.Error()
		// rove-web shows the bridge's message without its code.
		var api *bridge.APIError
		if errors.As(err, &api) && api.Message != "" {
			text = api.Message
		}
		p.load.Set(load{phase: failed, session: p.load.Peek().session, err: text})
	}
}
