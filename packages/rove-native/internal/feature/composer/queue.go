package composer

import (
	"context"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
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
			if sc.taskID == id {
				sc.fetchQueue(id)
				sc.tick.Set(sc.tick.Peek() + 1)
			}
		})
		ui.OnCleanup(cancel)
	})
	ui.Effect(func() {
		sc.queueSig.Get()
		app.Tabs.Get()
		sc.reclaim(h)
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
					s.FontSize(kit.Type(app).Meta), s.Padding(2, 6),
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

// reclaim puts messages still queued for an engine that has exited back in
// the message box, where they can be read and sent again.
func (sc *composerState) reclaim(h feature.ComposerHandle) {
	tab := sc.tab()
	exited := false
	for _, t := range sc.app.Tabs.Peek()[sc.taskID] {
		if t.ID == tab {
			exited = (t.Alive == nil || *t.Alive) && t.EngineAlive != nil && !*t.EngineAlive
		}
	}
	if !exited || h.TaskID() != sc.taskID {
		return
	}
	for _, q := range sc.queueSig.Peek() {
		own := q.TabID == tab && q.Restart.Model == "" && q.Restart.Effort == "" && q.By.Name == "" &&
			q.Waits != "unsure" && q.Waits != "aside" && !strings.HasPrefix(strings.ToLower(strings.TrimSpace(q.Text)), "[rove ")
		if own && !sc.reclaimed[q.ID] {
			if sc.reclaimed == nil {
				sc.reclaimed = map[string]bool{}
			}
			sc.reclaimed[q.ID] = true
			sc.queueEdit(h, q)
		}
	}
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
				s.FontSize(kit.Type(app).Meta), s.Shrink(0),
				s.TextColor(func() s.Color {
					if q.Waits == "unsure" {
						return app.Palette.Get().Warning
					}
					return app.Palette.Get().Muted
				}),
			)
		}
		text := queueText(q)
		ui.Text(text).Tooltip(text).Style(
			s.FontSize(kit.Type(app).Body), s.Grow(1), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Row().Style(
			s.Gap(4), s.Align(s.Center),
			s.Dynamic(func() s.Attr {
				if hovered.Get() {
					return s.Opacity(1)
				}
				return s.Opacity(0.5)
			}),
		).Children(func() {
			if q.Waits == "quiet" {
				kit.IconButton(app, kit.IconButtonProps{
					Key: "composer-queue-send:" + q.ID, Size: 24, SVG: arrowUpSVG,
					Label:   func() string { return i18n.T("composer.sendNowQuiet") },
					OnClick: func() { sc.queueSendNow(h, q.ID) },
				}).KeepFocus()
			}
			relayed := q.By.Name != "" || strings.HasPrefix(q.Text, "[rove ")
			if q.Restart.Model == "" && q.Restart.Effort == "" && (!relayed || q.Waits == "unsure") {
				kit.IconButton(app, kit.IconButtonProps{
					Key: "composer-queue-edit:" + q.ID, Size: 24, SVG: pencilSVG,
					Label:   func() string { return i18n.T("composer.queueEdit") },
					OnClick: func() { sc.queueEdit(h, q) },
				}).KeepFocus()
			}
			if !relayed || q.Waits == "unsure" || q.Restart.Model != "" || q.Restart.Effort != "" {
				kit.IconButton(app, kit.IconButtonProps{
					Key: "composer-queue-remove:" + q.ID, Size: 24, Icon: "close",
					Label:   func() string { return i18n.T("composer.remove") },
					OnClick: func() { sc.queueCancel(h, q.ID) },
				}).KeepFocus()
			}
		})
	})
}

func queueText(q queueItem) string {
	if pick := strings.Trim(q.Restart.Model+" · "+q.Restart.Effort, " ·"); pick != "" {
		return strings.ReplaceAll(i18n.T("composer.restartOn"), "{pick}", pick)
	}
	body, files := splitAttachments(q.Text)
	if body != "" || len(files) == 0 {
		return body
	}
	names := make([]string, len(files))
	for i, a := range files {
		names[i] = a.Name
	}
	return strings.Join(names, ", ")
}

func (sc *composerState) queueDrop(taskID, id string, then func()) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var reply struct {
			Cancelled bool   `json:"cancelled"`
			Reason    string `json:"reason"`
		}
		err := sc.do(ctx, "queue.cancel", map[string]any{"id": id, "taskId": taskID}, &reply)
		sc.dispatch(func() {
			switch {
			case err != nil:
				sc.toastError(kit.ErrorText(err))
			case !reply.Cancelled && reply.Reason == "pasting":
				sc.toastError(i18n.T("composer.queuePasting"))
			case !reply.Cancelled:
				sc.toastError(i18n.T("composer.queueGone"))
			case then != nil:
				then()
			}
			if sc.taskID == taskID {
				sc.fetchQueue(taskID)
			}
		})
	}()
}

func (sc *composerState) queueCancel(h feature.ComposerHandle, id string) {
	if taskID := h.TaskID(); taskID != "" {
		sc.queueDrop(taskID, id, nil)
	}
}

func (sc *composerState) queueEdit(h feature.ComposerHandle, q queueItem) {
	taskID, tab := h.TaskID(), h.TabID()
	if taskID == "" {
		return
	}
	text, atts := splitAttachments(q.Text)
	restore := func(above bool) {
		draft := h.DraftForTab(taskID, tab)
		switch {
		case text == "":
		case strings.TrimSpace(draft) == "":
			draft = text
		case above:
			draft = text + "\n\n" + draft
		default:
			draft = strings.TrimRight(draft, "\n ") + "\n" + text
		}
		h.SetDraftForTab(taskID, tab, draft)
		for _, a := range atts {
			h.AddAttachmentForTab(taskID, tab, a)
		}
		if h.TaskID() == taskID && h.TabID() == tab {
			h.Focus()
		}
	}
	if q.Waits == "aside" {
		restore(true)
		sc.queueDrop(taskID, q.ID, nil)
		return
	}
	sc.queueDrop(taskID, q.ID, func() { restore(false) })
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
				sc.toastError(kit.ErrorText(err))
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
