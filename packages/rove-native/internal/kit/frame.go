package kit

import "github.com/egoist/mygo/ui"

// NextFrame runs fn once, after the next frame has laid out. ui.AfterFrame
// alone runs it after every frame.
func NextFrame(fn func()) {
	done := false
	ui.AfterFrame(func() {
		if !done {
			done = true
			fn()
		}
	})
}
