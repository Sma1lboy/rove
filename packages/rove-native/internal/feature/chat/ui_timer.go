package chat

import (
	"sync"
	"time"

	"github.com/egoist/mygo/ui"
)

type uiTicker struct {
	mu     sync.Mutex
	closed bool
	cancel func()
}

func startUITicker(delay time.Duration, fn func()) *uiTicker {
	t := &uiTicker{}
	c := ui.Current()
	if c == nil {
		t.closed = true
		return t
	}
	var arm func()
	arm = func() {
		t.mu.Lock()
		if t.closed {
			t.mu.Unlock()
			return
		}
		t.cancel = c.After(delay, func() {
			t.mu.Lock()
			closed := t.closed
			t.mu.Unlock()
			if closed {
				return
			}
			fn()
			arm()
		})
		t.mu.Unlock()
	}
	arm()
	return t
}

func (t *uiTicker) Close() {
	t.mu.Lock()
	if t.closed {
		t.mu.Unlock()
		return
	}
	t.closed = true
	cancel := t.cancel
	t.cancel = nil
	t.mu.Unlock()
	if cancel != nil {
		cancel()
	}
}
