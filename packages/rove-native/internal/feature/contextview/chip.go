package contextview

import (
	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/meter"
	"rove-native/internal/state"
)

// chip reads for the composer's ring and popover (rove-web's useContextMeter).
// The reading itself lives in the store, so it shows again after a restart.
type chip struct {
	app     *state.App
	st      *store
	c       *ui.Context
	visible func() bool
	tabID   func() string

	// probed is the "task/tab" whose breakdown has been asked for.
	probed *ui.Signal[string]
	gen    int
	wait   func()
}

// Chip is the composer's context control: percent is a tracked read of the
// selected task's reading, body draws the popover and calls close to leave it.
func Chip(app *state.App, r *feature.Registry, tabID func() string) (percent func() (float64, bool), body func(close func())) {
	win := mygo.CurrentWindow()
	p := &chip{
		app: app, st: storeFor(app), c: ui.Current(), tabID: tabID,
		visible: func() bool { return win == nil || (win.IsVisible() && !win.IsMinimized()) },
		probed:  ui.NewSignal(""),
	}
	ui.Watch(func() buttonKey {
		conn := app.Conn.Get()
		key := buttonKey{task: app.Selected.Get(), tab: tabID(), hello: conn.Hello, open: conn.Status == state.Open}
		for _, task := range app.Payload.Get().Tasks {
			if task.ID == key.task {
				key.cue = task.TabStatus[key.tab].Kind
				break
			}
		}
		return key
	}, func(key, _ buttonKey) { p.sync(key) })
	ui.OnCleanup(p.stop)

	percent = func() (float64, bool) {
		m := p.meter()
		if m == nil || m.Percent == nil {
			return 0, false
		}
		return *m.Percent, true
	}
	return percent, p.popover(r)
}

func (p *chip) meter() *meter.Meter {
	task := p.app.Selected.Get()
	p.st.keptRev.Get()
	if task == "" {
		return nil
	}
	return p.st.keptMeter(task + "/" + p.tabID())
}

func (p *chip) stop() {
	p.gen++
	if p.wait != nil {
		p.wait()
		p.wait = nil
	}
}

func (p *chip) sync(key buttonKey) {
	p.stop()
	if !key.open || key.task == "" {
		return
	}
	p.ask(p.gen, key, false, 0)
}

// ask reads once, then probes until the daemon stops saying it is probing.
func (p *chip) ask(gen int, key buttonKey, probe bool, asked int) {
	if probe && !p.visible() {
		p.wait = p.c.After(recheckEvery, func() { p.ask(gen, key, probe, asked) })
		return
	}
	go func() {
		reply, err := p.st.usage(key.task, key.tab, probe)
		p.app.Post(func() {
			if gen != p.gen {
				return
			}
			at := key.task + "/" + key.tab
			if err != nil {
				p.probed.Set(at)
				return
			}
			switch {
			case !probe:
				p.st.keep(at, reply.Meter)
				p.ask(gen, key, true, 0)
			case reply.Probing && asked < probeRechecks:
				p.wait = p.c.After(recheckEvery, func() { p.ask(gen, key, true, asked+1) })
			default:
				p.st.keep(at, reply.Meter)
				p.probed.Set(at)
			}
		})
	}()
}
