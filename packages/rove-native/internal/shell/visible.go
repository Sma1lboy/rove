package shell

import (
	"time"

	"github.com/egoist/mygo/ui"
)

// everyVisible runs fn every d while the window shows, and once as it shows again.
func everyVisible(c *ui.Context, d time.Duration, fn func()) {
	hidden := c.WindowHidden()
	var cancel func()
	var arm func()
	arm = func() {
		cancel = c.After(d, func() {
			fn()
			arm()
		})
	}
	stop := func() {
		if cancel != nil {
			cancel()
			cancel = nil
		}
	}
	mounted := false
	ui.Effect(func() {
		off := hidden.Get()
		stop()
		if off {
			return
		}
		if mounted {
			fn()
		}
		mounted = true
		arm()
	})
	ui.OnCleanup(stop)
}
