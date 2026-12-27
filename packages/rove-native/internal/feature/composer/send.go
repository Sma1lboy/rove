package composer

import (
	"context"
	"encoding/json"
	"math"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func sendControls(app *state.App, h feature.ComposerHandle) {
	sc := stateOf(app)
	sc.bind(h)
	ui.Show(func() bool { return turnRunning(app) }, func() {
		stopButton(app, sc, h)
	}, func() {})
	ui.Show(func() bool {
		return !turnRunning(app) || strings.TrimSpace(h.Draft()) != "" || len(h.Attachments()) > 0 || len(sc.pendingSig.Get()) > 0
	}, func() {
		sendButton(app, sc, h)
	}, func() {})
}

func sendButton(app *state.App, sc *composerState, h feature.ComposerHandle) {
	ready := func() bool {
		return strings.TrimSpace(h.Draft()) != "" || len(h.Attachments()) > 0 || len(sc.pendingSig.Get()) > 0
	}
	busy := func() bool {
		sc.tick.Get()
		_, waiting := sc.afterUpload[sc.key()]
		return h.Sending() || waiting
	}
	label := func() string {
		if turnRunning(app) {
			return sendQueueLabel()
		}
		return i18n.T("composer.send")
	}
	hovered := ui.NewSignal(false)
	ui.Button("").Key("composer-send").Label(label).Tooltip(label).
		OnHover(hovered.Set).
		KeepFocus().
		Disabled(func() bool { return !ready() || busy() }).
		OnClick(func() { sc.submit(h, false) }).
		Style(
			s.Width(32), s.Height(32), s.Radius(999), s.Padding(0), s.Align(s.Center), s.Justify(s.Center),
			s.BorderWidth(0), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				p := app.Palette.Get()
				if !ready() {
					return p.Inset
				}
				if hovered.Get() && !busy() {
					return p.AccentHover
				}
				return p.Accent
			}),
			s.Disabled(s.Cursor(s.CursorDefault)),
		).Children(func() {
		ui.Show(func() bool { return ready() && busy() }, func() {
			loop := ui.Loop(time.Second, ui.Linear)
			ui.Row().Style(s.Gap(3), s.Align(s.Center)).Children(func() {
				for i := range 3 {
					delay := float32(i) * 0.16
					ui.Box().Style(
						s.Width(4), s.Height(4), s.Radius(999),
						s.Background(func() s.Color { return app.Palette.Get().Paper }),
						s.Opacity(func() float32 { return dotAlpha(loop.Get(), delay) }),
					)
				}
			})
		}, func() {
			ui.Icon(arrowUpSVG).Style(
				s.Width(16), s.Height(16),
				s.TextColor(func() s.Color {
					if ready() {
						return app.Palette.Get().Paper
					}
					return app.Palette.Get().Subtle
				}),
			)
		})
	})
}

func stopButton(app *state.App, sc *composerState, h feature.ComposerHandle) {
	hovered := ui.NewSignal(false)
	ui.Button("").Key("composer-stop").
		Label(func() string { return i18n.T("composer.stop") }).
		Tooltip(func() string { return i18n.T("composer.stop") }).
		KeepFocus().
		OnHover(hovered.Set).
		Disabled(func() bool { return sc.stopping.Get() }).
		OnClick(func() { sc.stop(h) }).
		Style(
			s.Width(32), s.Height(32), s.Radius(999), s.Padding(0), s.Align(s.Center), s.Justify(s.Center),
			s.BorderWidth(0), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				p := app.Palette.Get()
				if hovered.Get() {
					return p.Menu
				}
				return p.Hover
			}),
			s.Disabled(s.Opacity(0.6)),
		).Children(func() {
		ui.Box().Style(
			s.Width(10), s.Height(10), s.Radius(2),
			s.Background(func() s.Color { return app.Palette.Get().Ink }),
		)
	})
}

func (sc *composerState) stop(h feature.ComposerHandle) {
	taskID := h.TaskID()
	tab := sc.tab()
	answered := false
	if taskID == "" || sc.stopping.Peek() {
		return
	}
	sc.stopSeq++
	seq := sc.stopSeq
	sc.stoppingTask = taskID
	sc.stopping.Set(true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var out json.RawMessage
		err := sc.do(ctx, "tab.interrupt", map[string]any{"taskId": taskID, "tabId": tab}, &out)
		sc.dispatch(func() {
			answered = err == nil
			if seq != sc.stopSeq {
				return
			}
			if err != nil {
				sc.stoppingTask = ""
				sc.stopping.Set(false)
				sc.stopSeq++
				sc.toastError(kit.ErrorText(err))
			}
		})
	}()
	wait := sc.stopWait
	if wait <= 0 {
		wait = 5 * time.Second
	}
	time.AfterFunc(wait, func() {
		sc.dispatch(func() {
			if seq != sc.stopSeq {
				return
			}
			if !answered && sc.taskID == taskID && sc.taskLiveRunning(taskID) {
				sc.toastError(i18n.T("composer.stillWorking"))
			}
			sc.stoppingTask = ""
			sc.stopping.Set(false)
			sc.stopSeq++
		})
	})
}

func dotAlpha(t, delay float32) float32 {
	if t >= 1 {
		return 1
	}
	phase := math.Mod(float64(t-delay)+1, 1)
	var p float32
	if phase < 0.4 {
		p = 0.25 + 0.75*smoothStep(float32(phase)/0.4)
	} else {
		p = 0.25 + 0.75*(1-smoothStep((float32(phase)-0.4)/0.6))
	}
	return p
}

func smoothStep(x float32) float32 {
	return x * x * (3 - 2*x)
}

func (sc *composerState) submit(h feature.ComposerHandle, queue bool) {
	session := sessionKey(h.TaskID(), h.TabID())
	if list := sc.pending[session]; len(list) > 0 {
		for _, p := range list {
			if p.Failed != "" {
				sc.toastError(p.Name + ": " + p.Failed)
				return
			}
		}
		sc.learnSent(session, h.Draft())
		sc.afterUpload[session] = captured{text: h.Draft(), queued: queue}
		sc.tick.Set(sc.tick.Peek() + 1)
		return
	}
	if strings.TrimSpace(h.Draft()) == "" && len(h.Attachments()) == 0 {
		return
	}
	sc.learnSent(session, h.Draft())
	if queue || turnRunning(sc.app) {
		sc.refreshQueueSoon(h.TaskID())
	}
	h.Send(queue)
}

func sendHook(app *state.App, h feature.ComposerHandle, k feature.ComposerKey) bool {
	if k.Key == 0 {
		return false
	}
	if h.Composing != nil && h.Composing() {
		return false
	}
	sc := stateOf(app)
	sc.handle = h
	if h.TaskID() == "" {
		return false
	}
	if k.Key == ui.KeyEnter && k.Mods == ui.Shift {
		shiftEnter(h)
		return true
	}
	if k.Key == ui.KeyEnter && (k.Mods == ui.Cmd || k.Mods == ui.Ctrl) {
		sc.submit(h, true)
		return true
	}
	if k.Key == ui.KeyEnter && k.Mods == 0 {
		if h.Caret != nil && insideFence(h.Draft(), h.Caret()) {
			h.Insert("\n")
			return true
		}
		sc.submit(h, false)
		return true
	}
	if k.Key == ui.KeyEscape && k.Mods == 0 {
		if sc.anyMenuOpen() || strings.TrimSpace(h.Draft()) != "" || len(h.Attachments()) > 0 {
			return false
		}
		if h.SkipAsk != nil && h.SkipAsk() {
			return true
		}
		if turnRunning(app) {
			sc.stop(h)
			return true
		}
	}
	return false
}

func (sc *composerState) refreshQueueSoon(taskID string) {
	if taskID == "" {
		return
	}
	for _, delay := range []time.Duration{120 * time.Millisecond, 400 * time.Millisecond, 900 * time.Millisecond} {
		time.AfterFunc(delay, func() {
			sc.dispatch(func() {
				if sc.taskID == taskID {
					sc.fetchQueue(taskID)
				}
			})
		})
	}
}
