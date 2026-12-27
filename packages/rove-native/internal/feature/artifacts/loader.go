package artifacts

import (
	"context"
	"errors"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

const pollEvery = 3 * time.Second

var (
	postToUI = func(app *state.App, fn func()) { app.Post(fn) }
	goAsync  = func(work func()) { go work() }
)

type fileLoader struct {
	app    *state.App
	ctx    *ui.Context
	taskID string
	path   string
	rev    *ui.Signal[int]

	maxBytes int64
	parts    *fileParts
	loading  bool
	errTxt   string
	stale    bool

	progressRead  int64
	progressTotal int64

	busy  bool
	seq   int
	alive bool
	timer func()

	onParts  func(*fileParts)
	onChange func()
}

func newFileLoader(app *state.App, ctx *ui.Context, taskID, path string) *fileLoader {
	l := &fileLoader{
		app:      app,
		ctx:      ctx,
		taskID:   taskID,
		path:     path,
		rev:      ui.NewSignal(0),
		maxBytes: firstBytes,
		loading:  true,
	}
	return l
}

func (l *fileLoader) visible() bool {
	if l.app == nil {
		return true
	}
	if l.app.RightPanel.Peek() != "files" {
		return false
	}
	return l.app.Selected.Peek() == l.taskID
}

func (l *fileLoader) start() {
	l.alive = true
	ui.OnCleanup(l.stop)
	ui.WatchFunc(l.app.RightPanel.Get, func(_, _ string) { l.wake() }, nil)
	ui.WatchFunc(l.app.Selected.Get, func(_, _ string) { l.wake() }, nil)
	if l.ctx != nil {
		l.ctx.Post(func() {
			if l.alive {
				l.fetch(false)
				l.schedule()
			}
		})
		return
	}
	l.fetch(false)
	l.schedule()
}

func (l *fileLoader) stop() {
	l.alive = false
	l.cancelTimer()
	l.seq++
}

func (l *fileLoader) bump() {
	l.rev.Update(func(v int) int { return v + 1 })
	if l.onChange != nil {
		l.onChange()
	}
}

func (l *fileLoader) cancelTimer() {
	if l.timer != nil {
		l.timer()
		l.timer = nil
	}
}

func (l *fileLoader) schedule() {
	if !l.alive || l.ctx == nil || l.timer != nil {
		return
	}
	if !l.visible() {
		return
	}
	l.timer = l.ctx.After(pollEvery, l.tick)
}

func (l *fileLoader) wake() {
	if !l.alive {
		return
	}
	if !l.visible() {
		l.cancelTimer()
		return
	}
	l.schedule()
}

func (l *fileLoader) tick() {
	l.timer = nil
	if !l.alive {
		return
	}
	if l.visible() {
		l.fetch(false)
	}
	l.schedule()
}

func (l *fileLoader) fetch(force bool) {
	if l.busy || !l.alive {
		return
	}
	l.busy = true
	l.seq++
	seq := l.seq
	if l.parts == nil || force {
		if l.parts == nil {
			l.loading = true
		}
		l.errTxt = ""
	}
	prev := l.parts
	taskID, path, maxBytes := l.taskID, l.path, l.maxBytes
	if !force && prev != nil {
		l.loading = false
	}
	l.bump()
	goAsync(func() {
		if prev != nil && !force {
			version, size, err := probeVersion(l.app, taskID, path)
			postToUI(l.app, func() {
				if !l.alive || seq != l.seq {
					return
				}
				if err == nil && version == prev.version && size == prev.size {
					l.busy = false
					l.stale = false
					l.bump()
					return
				}
				if err == nil {
					l.busy = false
					l.fetch(true)
					return
				}
				l.finish(seq, nil, err, true)
			})
			return
		}
		next, err := readFileParts(l.app, taskID, path, maxBytes, func() bool { return l.alive && seq == l.seq }, func(read, total int64) {
			postToUI(l.app, func() {
				if !l.alive || seq != l.seq {
					return
				}
				l.progressRead, l.progressTotal = read, total
				l.bump()
			})
		})
		postToUI(l.app, func() { l.finish(seq, next, err, false) })
	})
}

func (l *fileLoader) finish(seq int, next *fileParts, err error, probed bool) {
	if !l.alive || seq != l.seq {
		return
	}
	l.busy = false
	l.loading = false
	l.progressRead, l.progressTotal = 0, 0
	if err != nil {
		if errors.Is(err, context.Canceled) {
			l.bump()
			return
		}
		if probed && l.parts != nil && !isFileError(err) {
			l.stale = true
			l.bump()
			return
		}
		if l.parts != nil && !probed && !isFileError(err) {
			l.stale = true
			l.bump()
			return
		}
		if isFileError(err) {
			l.parts = nil
		}
		l.errTxt = readFailure(err)
		l.stale = false
		l.bump()
		return
	}
	if next == nil {
		l.bump()
		return
	}
	l.parts = next
	l.errTxt = ""
	l.stale = false
	if l.onParts != nil {
		l.onParts(next)
	}
	l.bump()
}

func (l *fileLoader) retry() {
	l.errTxt = ""
	l.busy = false
	l.fetch(true)
}

func (l *fileLoader) readMore() {
	l.maxBytes = mostBytes
	l.busy = false
	l.fetch(true)
}
