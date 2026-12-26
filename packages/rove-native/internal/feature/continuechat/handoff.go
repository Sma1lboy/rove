package continuechat

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type handoffEngine struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Protocol  string `json:"protocol"`
	Enabled   *bool  `json:"enabled"`
	Installed *bool  `json:"installed"`
	Ready     *bool  `json:"ready"`
}

type handoffState struct {
	open, loading, busy, uncertain, replace *ui.Signal[bool]
	prompt, engine, err                     *ui.Signal[string]
	engines                                 *ui.Signal[[]handoffEngine]

	taskID, tabID string
	seq           int
	done          func(tabID string)
}

var handoffs sync.Map

func handoffFor(app *state.App) *handoffState {
	v, _ := handoffs.LoadOrStore(app, &handoffState{
		open: ui.NewSignal(false), loading: ui.NewSignal(false), busy: ui.NewSignal(false),
		uncertain: ui.NewSignal(false), replace: ui.NewSignal(false),
		prompt: ui.NewSignal(""), engine: ui.NewSignal(""), err: ui.NewSignal(""),
		engines: ui.NewSignalFunc([]handoffEngine(nil), func(a, b []handoffEngine) bool {
			return slices.Equal(a, b)
		}),
	})
	return v.(*handoffState)
}

// OpenHandoff moves one tab's conversation to another engine after the brief is reviewed.
func OpenHandoff(app *state.App, taskID, tabID string, done func(tabID string)) {
	h := handoffFor(app)
	h.seq++
	h.taskID, h.tabID, h.done = taskID, tabID, done
	h.prompt.Set("")
	h.engine.Set("")
	h.err.Set("")
	h.engines.Set(nil)
	h.busy.Set(false)
	h.uncertain.Set(false)
	h.replace.Set(false)
	h.loading.Set(true)
	h.open.Set(true)
	go h.load(app, h.seq, taskID, tabID)
}

func (h *handoffState) load(app *state.App, seq int, taskID, tabID string) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	var tabs struct {
		Tabs []struct {
			ID             string `json:"id"`
			EngineProtocol string `json:"engineProtocol"`
			Status         *struct {
				Reason string `json:"reason"`
			} `json:"status"`
		} `json:"tabs"`
	}
	var list struct {
		Engines   []handoffEngine `json:"engines"`
		Preferred string          `json:"preferred"`
	}
	var brief struct {
		Kind   string `json:"kind"`
		Prompt string `json:"prompt"`
	}
	tabsErr := app.Client.Request(ctx, "task.tabs", map[string]any{"taskId": taskID}, &tabs)
	listErr := app.Client.Request(ctx, "engines.list", nil, &list)
	briefErr := app.Client.Request(ctx, "tab.handoff", map[string]any{"taskId": taskID, "tabId": tabID, "review": true}, &brief)
	app.Post(func() {
		if seq != h.seq {
			return
		}
		h.loading.Set(false)
		source := ""
		for _, t := range tabs.Tabs {
			if tabsErr == nil && t.ID == tabID {
				source = t.EngineProtocol
				h.replace.Set(t.Status != nil && t.Status.Reason == "dead")
			}
		}
		offered := slices.DeleteFunc(list.Engines, func(e handoffEngine) bool {
			return e.Enabled != nil && !*e.Enabled || e.Installed != nil && !*e.Installed || e.Ready != nil && !*e.Ready
		})
		if listErr == nil {
			h.engines.Set(offered)
			pick := ""
			for _, e := range offered {
				if e.Protocol != source && (pick == "" || e.ID == list.Preferred) {
					pick = e.ID
				}
			}
			h.engine.Set(pick)
		}
		switch {
		case briefErr == nil && brief.Kind == "handoff" && brief.Prompt != "":
			h.prompt.Set(brief.Prompt)
		case briefErr == nil && brief.Kind == "no-transcript":
			h.err.Set(i18n.Peek("continuechat.handoffMissing"))
		default:
			h.err.Set(i18n.Peek("continuechat.handoffFailed"))
		}
	})
}

func (h *handoffState) blocked() bool {
	return h.busy.Get() || h.loading.Get() || h.uncertain.Get() || h.engine.Get() == "" || strings.TrimSpace(h.prompt.Get()) == ""
}

func (h *handoffState) send(app *state.App) {
	if h.busy.Peek() || h.loading.Peek() || h.uncertain.Peek() || h.engine.Peek() == "" || strings.TrimSpace(h.prompt.Peek()) == "" {
		return
	}
	args := map[string]any{"taskId": h.taskID, "kind": "handoff", "engine": h.engine.Peek(), "prompt": h.prompt.Peek()}
	if h.replace.Peek() {
		args["replaceTab"] = h.tabID
	}
	h.busy.Set(true)
	h.err.Set("")
	seq, taskID := h.seq, h.taskID
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()
		var reply struct {
			TabID string `json:"tabId"`
		}
		err := app.Client.Request(ctx, "tab.new", args, &reply)
		app.Post(func() {
			if seq != h.seq {
				return
			}
			h.busy.Set(false)
			if err != nil {
				h.uncertain.Set(bridge.Uncertain(err))
				h.err.Set(i18n.Peek("continuechat.handoffUnconfirmed"))
				return
			}
			h.open.Set(false)
			app.Select(taskID)
			if h.done != nil && reply.TabID != "" {
				h.done(reply.TabID)
			}
		})
	}()
}

func handoffDialog(app *state.App) {
	h := handoffFor(app)
	ui.Dialog(h.open, func(panel ui.Element) {
		ink := func() s.Color { return app.Palette.Get().Ink }
		muted := func() s.Color { return app.Palette.Get().Muted }
		closeIt := func() {
			if !h.busy.Peek() {
				h.open.Set(false)
			}
		}
		panel.Key("handoff-dialog").Label(i18n.T("continuechat.handoffTitle")).Style(
			s.Width(560), s.MaxWidth(s.Percent(100)), s.Padding(20), s.Gap(12), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		panel.OverlayShortcut(0, ui.KeyEscape, closeIt)
		panel.Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
				ui.Text(func() string { return i18n.T("continuechat.handoffTitle") }).Style(
					s.FontSize(16), s.FontWeight(s.Semibold), s.Grow(1), s.TextColor(ink),
				)
				closeButton(app, closeIt)
			})
			ui.Text(func() string { return i18n.T("continuechat.handoffReview") }).Style(s.FontSize(12), s.LineHeight(1.4), s.TextColor(muted))
			ui.Show(h.replace.Get, func() {
				ui.Text(func() string { return i18n.T("continuechat.handoffReplace") }).Style(s.FontSize(12), s.TextColor(muted))
			}, func() {})
			ui.Show(h.loading.Get, func() {
				ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
					ui.Spinner().Style(s.Width(14), s.Height(14))
					ui.Text(func() string { return i18n.T("continuechat.handoffLoading") }).Style(s.FontSize(13), s.TextColor(muted))
				})
			}, func() {
				ui.TextAreaBase(h.prompt).Lines(6, 14).Style(
					s.Width(s.Fill), s.Padding(10, 12), s.FontSize(13), s.LineHeight(1.45), s.Radius(10),
					s.TextColor(ink), s.Background(func() s.Color { return app.Palette.Get().Inset }),
					s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				).Key("handoff-prompt").Label(func() string { return i18n.T("continuechat.handoffTitle") }).Focus()
				ui.Text(func() string {
					return fmt.Sprintf(i18n.T("continuechat.handoffCount"), utf8.RuneCountInString(h.prompt.Get()))
				}).Style(s.FontSize(12), s.TextColor(muted))
			})
			ui.DynamicOn(func() string {
				ids := ""
				for _, e := range h.engines.Get() {
					ids += e.ID + ","
				}
				return ids
			}, func(string) {
				list := h.engines.Peek()
				ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Wrap(true)).Children(func() {
					for _, e := range list {
						id, name := e.ID, e.Name
						ui.Button(name).Key("handoff-engine:"+id).OnClick(func() { h.engine.Set(id) }).Style(
							s.Height(28), s.Padding(0, 10), s.Radius(999), s.FontSize(12),
							s.BorderWidth(1), s.BorderColor(func() s.Color {
								if h.engine.Get() == id {
									return app.Palette.Get().Accent
								}
								return app.Palette.Get().Line
							}),
							s.Background(s.Transparent), s.TextColor(ink),
						)
					}
				})
			})
			ui.Show(func() bool { return !h.loading.Get() && h.engine.Get() == "" }, func() {
				ui.Text(func() string { return i18n.T("continuechat.handoffChoose") }).Style(s.FontSize(12), s.TextColor(muted))
			}, func() {})
			ui.Show(func() bool { return h.err.Get() != "" }, func() {
				ui.Text(func() string { return h.err.Get() }).Style(
					s.FontSize(12), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Error }),
				)
			}, func() {})
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Justify(s.End)).Children(func() {
				ui.Button(func() string { return i18n.T("continuechat.cancel") }).Key("handoff-cancel").OnClick(closeIt).
					Style(s.Height(30), s.Padding(0, 12), s.Radius(8), s.FontSize(13))
				ui.PrimaryButton(func() string {
					if h.busy.Get() {
						return i18n.T("continuechat.sending")
					}
					name := ""
					for _, e := range h.engines.Get() {
						if e.ID == h.engine.Get() {
							name = e.Name
						}
					}
					return fmt.Sprintf(i18n.T("continuechat.handoffSend"), name)
				}).Key("handoff-send").Disabled(h.blocked).OnClick(func() { h.send(app) }).
					Style(s.Height(30), s.Padding(0, 14), s.Radius(8), s.FontSize(13))
			})
		})
	})
}
