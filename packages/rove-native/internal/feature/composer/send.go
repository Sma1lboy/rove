package composer

import (
	"context"
	"encoding/json"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func sendControls(app *state.App, h feature.ComposerHandle) {
	sc := stateOf(app)
	sc.bind(h)
	ui.Show(func() bool { return turnRunning(app) }, func() {
		stopButton(app, sc, h)
	}, func() {})
	ui.Show(func() bool {
		return !turnRunning(app) || strings.TrimSpace(h.Draft()) != "" || len(h.Attachments()) > 0
	}, func() {
		sendButton(app, sc, h)
	}, func() {})
}

func sendButton(app *state.App, sc *composerState, h feature.ComposerHandle) {
	ready := func() bool {
		return (strings.TrimSpace(h.Draft()) != "" || len(h.Attachments()) > 0) && app.IsOpen()
	}
	busy := func() bool { return h.Sending() }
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
		OnClick(func() {
			taskID := h.TaskID()
			if len(sc.pending[taskID]) > 0 {
				sc.afterUpload[taskID] = "send"
				return
			}
			if strings.TrimSpace(h.Draft()) == "" {
				sc.sendDirect(h, taskID, false)
				return
			}
			h.Send()
		}).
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
			ui.Row().Style(s.Gap(3), s.Align(s.Center)).Children(func() {
				for range 3 {
					ui.Box().Style(
						s.Width(4), s.Height(4), s.Radius(999),
						s.Background(func() s.Color { return app.Palette.Get().Paper }),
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
	if taskID == "" || sc.stopping.Peek() {
		return
	}
	sc.stopping.Set(true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var out json.RawMessage
		err := sc.do(ctx, "tab.interrupt", map[string]any{"taskId": taskID, "tabId": tabID}, &out)
		sc.dispatch(func() {
			sc.stopping.Set(false)
			if err != nil {
				sc.toast(i18n.T("composer.stopFailed") + ": " + requestError(err))
			}
		})
	}()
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
	taskID := h.TaskID()
	if taskID == "" {
		return false
	}
	if k.Key == ui.KeyEnter && k.Mods == ui.Cmd {
		if len(sc.pending[taskID]) > 0 {
			sc.afterUpload[taskID] = "queue"
			return true
		}
		if strings.TrimSpace(h.Draft()) == "" && len(h.Attachments()) == 0 {
			return true
		}
		if turnRunning(app) {
			sc.queueSend(h, taskID)
		} else {
			h.Send()
		}
		return true
	}
	if k.Key == ui.KeyEnter && k.Mods == 0 {
		if len(sc.pending[taskID]) > 0 {
			sc.afterUpload[taskID] = "send"
			return true
		}
		if strings.TrimSpace(h.Draft()) == "" && len(h.Attachments()) > 0 {
			sc.sendDirect(h, taskID, false)
			return true
		}
		return false
	}
	if k.Key == ui.KeyEscape && k.Mods == 0 {
		if sc.modelOpen.Peek() || sc.effortOpen.Peek() {
			return false
		}
		if strings.TrimSpace(h.Draft()) == "" && len(h.Attachments()) == 0 && turnRunning(app) {
			sc.stop(h)
			return true
		}
	}
	return false
}

func (sc *composerState) queueSend(h feature.ComposerHandle, taskID string) {
	sc.sendDirect(h, taskID, true)
}

func (sc *composerState) sendDirect(h feature.ComposerHandle, taskID string, queued bool) {
	if taskID == "" || sc.queuing[taskID] {
		return
	}
	text := strings.TrimSpace(h.Draft())
	attachments := append([]feature.Attachment(nil), h.Attachments()...)
	prompt := withFiles(text, attachments)
	if strings.TrimSpace(prompt) == "" {
		return
	}
	ids := make([]string, 0, len(attachments))
	for _, a := range attachments {
		if a.ID != "" {
			ids = append(ids, a.ID)
		}
	}
	sc.queuing[taskID] = true
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
		defer cancel()
		args := map[string]any{"taskId": taskID, "tabId": tabID, "prompt": prompt, "once": newOnce()}
		if queued {
			args["queue"] = true
		}
		var reply bridge.SendReply
		err := sc.do(ctx, "tab.send", args, &reply)
		sc.dispatch(func() {
			delete(sc.queuing, taskID)
			if err != nil {
				sc.toast(i18n.T("composer.sendFailed") + ": " + requestError(err))
				return
			}
			if !reply.Delivered && !reply.Queued {
				msg := i18n.T("composer.sendFailed")
				if reply.Reason != "" {
					msg += ": " + reply.Reason
				}
				sc.toast(msg)
				return
			}
			if reply.Queued {
				sc.toast(i18n.T("composer.queuedToast"))
			}
			if h.TaskID() == taskID && strings.TrimSpace(h.Draft()) == text {
				h.SetDraftFor(taskID, "")
			}
			if len(ids) > 0 {
				h.RemoveAttachmentsFor(taskID, ids)
			}
			if queued || reply.Queued {
				sc.fetchQueue(taskID)
			}
		})
	}()
}
