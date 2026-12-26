package composer

import (
	"context"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

var namedWaits = map[string]string{
	"answer":  "composer.queuedAnswer",
	"limit":   "composer.queuedLimit",
	"engine":  "composer.queuedEngine",
	"unsure":  "composer.queuedUnsure",
	"aside":   "composer.queuedAside",
	"quiet":   "composer.queuedQuiet",
	"sending": "composer.queuedSending",
}

func queueArea(app *state.App, h feature.ComposerHandle) {
	sc := stateOf(app)
	sc.bind(h)
	ui.Effect(func() {
		id := app.Selected.Get()
		sc.tick.Get()
		if id == "" || (!turnRunning(app) && len(sc.queueSig.Get()) == 0) {
			return
		}
		c := ui.Current()
		cancel := c.After(4*time.Second, func() {
			if sc.taskID == id && app.Selected.Peek() == id {
				sc.fetchQueue(id)
				sc.tick.Set(sc.tick.Peek() + 1)
			}
		})
		ui.OnCleanup(cancel)
	})
	ui.Show(func() bool { return len(sc.queueSig.Get()) > 0 || sc.queueErr.Get() != "" }, func() {
		ui.Column().Style(
			s.Width(s.Fill), s.Padding(6, 2, 6, 2),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
			s.BorderWidth(0, 0, 1, 0),
			s.BorderColor(func() s.Color { return app.Palette.Get().Line.Alpha(0.7) }),
		).Children(func() {
			ui.Show(func() bool { return sc.queueErr.Get() != "" }, func() {
				ui.Text(func() string { return i18n.T("composer.queueUnread") }).Style(
					s.FontSize(typeScale(app).Meta), s.Padding(2, 6),
					s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
				)
			}, func() {})
			ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(104)).Children(func() {
				ui.Column().Style(s.Width(s.Fill)).Children(func() {
					ui.For(sc.queueSig, func(q queueItem) string { return q.ID }, func(q queueItem) {
						queueRow(app, sc, h, q)
					})
				})
			})
		})
	}, func() {})
}

func queueRow(app *state.App, sc *composerState, h feature.ComposerHandle, q queueItem) {
	hovered := ui.NewSignal(false)
	ui.Row().Key("composer-queued:"+q.ID).Style(
		s.Height(28), s.Width(s.Fill), s.Padding(0, 12, 0, 10), s.Gap(8), s.Align(s.Center), s.Radius(8),
	).OnHover(hovered.Set).Children(func() {
		ui.Icon(clockSVG).Tooltip(func() string { return i18n.T("composer.queued") }).Style(
			s.Width(16), s.Height(16),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		if key, ok := namedWaits[q.Waits]; ok {
			ui.Text(func() string { return i18n.T(key) }).Style(
				s.FontSize(typeScale(app).Meta), s.Shrink(0),
				s.TextColor(func() s.Color {
					if q.Waits == "unsure" {
						return app.Palette.Get().Warning
					}
					return app.Palette.Get().Muted
				}),
			)
		}
		ui.Text(q.Text).Tooltip(q.Text).Style(
			s.FontSize(typeScale(app).Body), s.Grow(1), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Row().Style(
			s.Gap(2), s.Align(s.Center),
			s.Dynamic(func() s.Attr {
				if hovered.Get() {
					return s.Opacity(1)
				}
				return s.Opacity(0.55)
			}),
		).Children(func() {
			if q.Waits == "quiet" || q.Waits == "rest" {
				boxButton(ui.Box().Key("composer-queue-send:"+q.ID).
					Label(func() string { return i18n.T("composer.sendNow") }).
					Tooltip(func() string { return i18n.T("composer.sendNow") }).
					KeepFocus(), func() { sc.queueSendNow(h, q.ID) }).
					Style(queueToolStyle(app)).Children(func() {
					ui.Icon(arrowUpSVG).Style(
						s.Width(16), s.Height(16),
						s.TextColor(func() s.Color {
							if hovered.Get() {
								return app.Palette.Get().Ink
							}
							return app.Palette.Get().Subtle
						}),
					)
				})
			}
			boxButton(ui.Box().Key("composer-queue-edit:"+q.ID).
				Label(func() string { return i18n.T("composer.queueEdit") }).
				Tooltip(func() string { return i18n.T("composer.queueEdit") }).
				KeepFocus(), func() { sc.queueEdit(h, q.ID, q.Text) }).
				Style(queueToolStyle(app)).Children(func() {
				ui.Icon(pencilSVG).Style(
					s.Width(16), s.Height(16),
					s.TextColor(func() s.Color {
						if hovered.Get() {
							return app.Palette.Get().Ink
						}
						return app.Palette.Get().Subtle
					}),
				)
			})
			boxButton(ui.Box().Key("composer-queue-remove:"+q.ID).
				Label(func() string { return i18n.T("composer.remove") }).
				Tooltip(func() string { return i18n.T("composer.remove") }).
				KeepFocus(), func() { sc.queueCancel(h, q.ID) }).
				Style(queueToolStyle(app)).Children(func() {
				icons.Icon("close").Style(
					s.Width(16), s.Height(16),
					s.TextColor(func() s.Color {
						if hovered.Get() {
							return app.Palette.Get().Ink
						}
						return app.Palette.Get().Subtle
					}),
				)
			})
		})
	})
}

func queueToolStyle(app *state.App) s.Attr {
	return s.Of(
		s.Width(24), s.Height(24), s.Radius(6), s.Align(s.Center), s.Justify(s.Center),
		s.Cursor(s.CursorPointer), s.Background(s.Transparent),
		s.Hover(s.Background(s.Palette.SurfaceHover)),
	)
}

func (sc *composerState) queueCancel(h feature.ComposerHandle, id string) {
	taskID := h.TaskID()
	if taskID == "" {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var reply struct {
			Cancelled bool   `json:"cancelled"`
			Reason    string `json:"reason"`
		}
		err := sc.do(ctx, "queue.cancel", map[string]any{"id": id, "taskId": taskID}, &reply)
		sc.dispatch(func() {
			if err != nil {
				sc.toastError(i18n.T("composer.removeFailed") + ": " + requestError(err))
			} else if !reply.Cancelled {
				if reply.Reason == "pasting" {
					sc.toastError(i18n.T("composer.queuePasting"))
				} else {
					sc.toastError(i18n.T("composer.queueGone"))
				}
			}
			sc.fetchQueue(taskID)
		})
	}()
}

func (sc *composerState) queueEdit(h feature.ComposerHandle, id, text string) {
	taskID := h.TaskID()
	if taskID == "" {
		return
	}
	restoredText, restoredAtts := splitAttachments(text)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var reply struct {
			Cancelled bool   `json:"cancelled"`
			Reason    string `json:"reason"`
		}
		err := sc.do(ctx, "queue.cancel", map[string]any{"id": id, "taskId": taskID}, &reply)
		sc.dispatch(func() {
			if err != nil {
				sc.toastError(i18n.T("composer.removeFailed") + ": " + requestError(err))
				sc.fetchQueue(taskID)
				return
			}
			if !reply.Cancelled {
				if reply.Reason == "pasting" {
					sc.toastError(i18n.T("composer.queuePasting"))
				} else {
					sc.toastError(i18n.T("composer.queueGone"))
				}
				sc.fetchQueue(taskID)
				return
			}
			draft := ""
			if h.DraftFor != nil {
				draft = h.DraftFor(taskID)
			} else if h.TaskID() == taskID && h.Draft != nil {
				draft = h.Draft()
			}
			if restoredText != "" {
				if strings.TrimSpace(draft) == "" {
					draft = restoredText
				} else {
					draft = strings.TrimRight(draft, "\n ") + "\n" + restoredText
				}
			}
			h.SetDraftFor(taskID, draft)
			for _, a := range restoredAtts {
				h.AddAttachmentFor(taskID, a)
			}
			if h.TaskID() == taskID && h.Focus != nil {
				h.Focus()
			}
			sc.fetchQueue(taskID)
		})
	}()
}

func (sc *composerState) queueSendNow(h feature.ComposerHandle, id string) {
	taskID := h.TaskID()
	if taskID == "" {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var reply struct {
			Sending bool   `json:"sending"`
			Reason  string `json:"reason"`
		}
		err := sc.do(ctx, "queue.send", map[string]any{"id": id, "taskId": taskID}, &reply)
		sc.dispatch(func() {
			if err != nil {
				sc.toastError(i18n.T("composer.sendFailed") + ": " + requestError(err))
			} else if !reply.Sending {
				if reply.Reason == "not-found" {
					sc.toastError(i18n.T("composer.queueGone"))
				} else {
					sc.toastError(i18n.T("composer.queueStillWaits"))
				}
			}
			sc.fetchQueue(taskID)
		})
	}()
}
