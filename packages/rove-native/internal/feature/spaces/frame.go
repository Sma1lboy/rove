package spaces

import (
	"encoding/json"
	"slices"
	"time"

	"rove-native/internal/kit"
	"rove-native/internal/pagebundle"
	"rove-native/internal/pagebundle/sandbox"
)

const (
	settleAfter = 700 * time.Millisecond
	loadLimit   = 8 * time.Second
	checkLimit  = 20 * time.Second
)

type frameHooks struct {
	loaded      func(ok bool, errs []string)
	unsupported func(why string)
	open        func(target string)
	run         func(job string, params map[string]any, done func(json.RawMessage, error))
	typing      func()
	placed      func(place json.RawMessage)
}

// frame runs one version of a space's page in the sandbox. UI thread only.
type frame struct {
	m       *Model
	live    *liveSpace
	version int
	seen    bool
	place   json.RawMessage
	hooks   frameHooks

	page    *sandbox.Page
	port    *attached
	errs    []string
	judged  bool
	closed  bool
	settled *time.Timer
	limit   *time.Timer
}

func (m *Model) newFrame(live *liveSpace, version int, seen bool, place json.RawMessage, hooks frameHooks) *frame {
	if m.win == nil {
		return nil
	}
	f := &frame{m: m, live: live, version: version, seen: seen, place: place, hooks: hooks}
	page, err := sandbox.New(m.win, func(fn func()) { m.app.Post(fn) }, f.said)
	if err != nil {
		return nil
	}
	f.page = page
	f.load()
	return f
}

func (f *frame) later(d time.Duration, fn func()) *time.Timer {
	return time.AfterFunc(d, func() {
		f.m.app.Post(func() {
			if !f.closed {
				fn()
			}
		})
	})
}

func (f *frame) load() {
	if f.closed {
		return
	}
	app, space, version := f.m.app, f.live.space, f.version
	go func() {
		index, _, err := spaceFile(app, space, version, "index.html")
		var bundle *pagebundle.Bundle
		if err == nil {
			var lost error
			bundle = pagebundle.BundlePage(string(index), "index.html", func(rel string) ([]byte, bool, int64, bool) {
				data, size, ferr := spaceFile(app, space, version, rel)
				if ferr != nil {
					if !saidBySpace(ferr) {
						lost = ferr
					}
					return nil, false, 0, false
				}
				return data, false, size, true
			})
			err = lost
		}
		app.Post(func() {
			if f.closed {
				return
			}
			switch {
			case err == nil:
				f.show(bundle.HTML)
			case saidBySpace(err):
				f.failed(kit.ErrorText(err))
			default:
				f.m.waits[f] = kit.Offline(err)
			}
		})
	}()
}

func (f *frame) show(html string) {
	p := f.m.app.Palette.Peek()
	f.page.Show(sandbox.Doc{HTML: sandbox.SpaceDocument(html, p.Dark, p.Paper), Dark: p.Dark, Place: f.place})
	var limit func()
	limit = func() {
		f.limit = f.later(loadLimit, func() {
			if f.live.hasRev {
				f.failed("the page did not finish loading")
			} else {
				limit()
			}
		})
	}
	limit()
}

func (f *frame) said(said sandbox.Said) {
	if f.closed {
		return
	}
	switch said.Rove {
	case "attach":
		f.detach()
		f.port = f.live.attach(f, !f.seen)
	case "port":
		if f.port != nil {
			f.port.hear(said.Data)
		}
	case "page":
		if said.Refused && f.port == nil {
			f.hooks.unsupported("old")
		} else if said.Missing {
			f.hooks.unsupported("cut")
		} else if len(said.Place) > 0 {
			f.hooks.placed(said.Place)
		}
	}
}

func (f *frame) post(msg any) {
	if f.page != nil {
		f.page.Post(msg)
	}
}

func (f *frame) typing() { f.hooks.typing() }

func stopTimer(t *time.Timer) {
	if t != nil {
		t.Stop()
	}
}

func (f *frame) judge() {
	stopTimer(f.limit)
	stopTimer(f.settled)
	if f.judged {
		return
	}
	f.judged = true
	f.hooks.loaded(len(f.errs) == 0, slices.Clone(f.errs))
}

func (f *frame) settle() {
	stopTimer(f.limit)
	stopTimer(f.settled)
	f.settled = f.later(settleAfter, f.judge)
}

func (f *frame) failed(message string) {
	if f.judged {
		return
	}
	f.errs = append(f.errs, message)
	f.settle()
}

func (f *frame) see(seen bool) {
	f.seen = seen
	if seen && f.port != nil {
		f.port.release()
	}
}

func (f *frame) detach() {
	if f.port != nil {
		delete(f.live.pages, f.port)
		f.port = nil
	}
}

func (f *frame) close() {
	if f.closed {
		return
	}
	f.closed = true
	stopTimer(f.limit)
	stopTimer(f.settled)
	delete(f.m.waits, f)
	f.detach()
	f.page.Close()
}

// check loads a version out of sight, as the daemon asked, and reports it.
type check struct {
	live  *liveSpace
	frame *frame
	timer *time.Timer
}

func (m *Model) endCheck(space string, c *check) {
	if m.checks[space] != c {
		return
	}
	delete(m.checks, space)
	stopTimer(c.timer)
	if c.frame != nil {
		c.frame.close()
	}
	m.release(c.live)
}

func (m *Model) startCheck(space string, version int) {
	c := &check{live: m.hold(space)}
	// Held before the old one lets go, so the space is not closed in between.
	if old := m.checks[space]; old != nil {
		m.endCheck(space, old)
	}
	m.checks[space] = c
	c.frame = m.newFrame(c.live, version, false, nil, frameHooks{
		loaded: func(ok bool, errs []string) {
			spaceReport(m.app, space, version, ok, errs)
			m.endCheck(space, c)
		},
		unsupported: func(string) { m.endCheck(space, c) },
		open:        func(string) {},
		run:         func(_ string, _ map[string]any, done func(json.RawMessage, error)) { done(nil, nil) },
		typing:      func() {},
		placed:      func(json.RawMessage) {},
	})
	c.timer = time.AfterFunc(checkLimit, func() { m.app.Post(func() { m.endCheck(space, c) }) })
}
