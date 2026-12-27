package settings

import (
	"sync"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type loader[T any] struct {
	app     *state.App
	op      string
	args    map[string]any
	data    *ui.Signal[T]
	loaded  *ui.Signal[int]
	err     *ui.Signal[string]
	mu      sync.Mutex
	started bool
	loading bool
	pending bool
}

func newLoader[T any](app *state.App, op string, args map[string]any) *loader[T] {
	if args == nil {
		args = map[string]any{}
	}
	var zero T
	return &loader[T]{
		app:    app,
		op:     op,
		args:   args,
		data:   ui.NewSignalFunc(zero, nil),
		loaded: ui.NewSignal(0),
		err:    ui.NewSignal(""),
	}
}

func (l *loader[T]) ensure() {
	l.mu.Lock()
	if l.started {
		l.mu.Unlock()
		return
	}
	l.started = true
	l.mu.Unlock()
	l.app.Client.OnOpen(func() { l.reloadIfStarted() })
	go l.load()
}

func (l *loader[T]) reloadIfStarted() {
	l.mu.Lock()
	started := l.started
	l.mu.Unlock()
	if started {
		go l.load()
	}
}

func (l *loader[T]) reload() {
	go l.load()
}

func (l *loader[T]) load() {
	l.mu.Lock()
	if l.loading {
		l.pending = true
		l.mu.Unlock()
		return
	}
	l.loading = true
	l.mu.Unlock()
	for {
		var out T
		err := kit.Call(l.app, 15*time.Second, l.op, l.args, &out)
		l.app.Post(func() {
			if err != nil {
				if l.loaded.Peek() == 0 {
					l.err.Set(kit.ErrorText(err))
					l.loaded.Set(2)
				}
				return
			}
			l.data.Set(out)
			l.err.Set("")
			l.loaded.Set(1)
		})
		l.mu.Lock()
		if !l.pending {
			l.loading = false
			l.mu.Unlock()
			return
		}
		l.pending = false
		l.mu.Unlock()
	}
}

func (l *loader[T]) reset() {
	l.err.Set("")
	l.loaded.Set(0)
	go l.load()
}

func loadStateFor[T any](m *model, key, op string, args map[string]any) *loader[T] {
	return m.stateOf(key, func() any {
		return newLoader[T](m.app, op, args)
	}).(*loader[T])
}

func loaderStatus[T any](app *state.App, l *loader[T], key, errKey string, retry func()) {
	sz := kit.Type(app)
	ui.Column().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Start)).Children(func() {
		ui.Show(func() bool { return l.loaded.Get() == 0 }, func() {
			ui.Text(tr("settings.loading")).Style(
				s.FontSize(sz.Body),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}, func() {
			ui.Text(func() string { return tf(errKey, "error", l.err.Get()) }).Style(
				s.FontSize(sz.Body), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Error }),
			)
			kit.Button(app, kit.ButtonProps{Key: key + ":retry", Label: tr("settings.retry"), OnClick: retry})
		})
	})
}
