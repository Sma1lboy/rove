package chat

import (
	"cmp"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

var (
	noModelRe    = regexp.MustCompile(`(?i)issue with the selected model|model\b.*\b(is not available|is not supported|does not exist|not found)|model_not_found|invalid model`)
	namedModelRe = regexp.MustCompile("(?i)selected model \\(([^)]+)\\)|model [`\"']([^`\"']+)[`\"']|[`\"']([^`\"']+)[`\"'] model")
)

// modelFailureLine is the sentence for an error that means the model cannot be used.
func modelFailureLine(text string) (string, bool) {
	if !noModelRe.MatchString(text) {
		return "", false
	}
	if g := namedModelRe.FindStringSubmatch(text); g != nil {
		return fmt.Sprintf(i18n.T("rewind.noModel"), cmp.Or(g[1], g[2], g[3])), true
	}
	return i18n.T("rewind.noModelUnnamed"), true
}

// turnError is the live error under the thread's last message, if e is it.
// A nil e asks for a thread with no messages at all.
func (m *Model) turnError(e *Entry) string {
	lv, entries := m.Live.Get(), m.Entries.Get()
	live := lv.Live
	if live == nil || live.Error == "" || live.Working || live.Ask != nil {
		return ""
	}
	if e == nil {
		if len(entries) != 0 {
			return ""
		}
		return live.Error
	}
	// A message already on its way again hides the old failure.
	if len(entries) == 0 || entries[len(entries)-1] != e || e.Pending {
		return ""
	}
	return live.Error
}

// lastTurn is what was last sent and how many tools ran after it.
func lastTurn(entries []*Entry) (sent string, ran int) {
	for i, b := range slices.Backward(entries) {
		if b.Role != "user" {
			continue
		}
		for _, later := range entries[i+1:] {
			ran += len(later.Tools.Peek())
		}
		return strings.TrimSpace(promptWithFiles(b.Text.Peek(), b.Attachments)), ran
	}
	return "", 0
}

func failedTurnRow(app *state.App, m *Model, e *Entry) {
	type key struct{ err, failure string }
	ui.DynamicOn(func() key {
		k := key{err: m.turnError(e)}
		if k.err != "" {
			k.failure = string(m.Live.Get().Live.Failure)
		}
		return k
	}, func(k key) {
		session := m.current()
		if k.err == "" || session == nil {
			return
		}
		sent, ran := lastTurn(session.baseEntries)
		sending := ui.NewSignal(false)
		again := func() {
			sending.Set(true)
			m.SendText(session.id, cmp.Or(session.tabID, session.liveTabID), sent, func(err error) {
				if err != nil {
					sending.Set(false)
				}
			})
		}
		box := ui.Column().Key("chat-failed-turn")
		if f, ok := parseStartFailure(k.failure); ok {
			if sent == "" {
				again = nil
			}
			box.Style(s.Width(s.Fill), s.Padding(16, 0, 8, 24)).Children(func() {
				engineFailure(app, m, session.id, cmp.Or(session.tabID, session.liveTabID), f, sending, again)
			})
			return
		}
		shown := e != nil && e.Role == "system" && e.Text.Peek() == k.err
		lost, isModel := modelFailureLine(k.err)
		told := shown && isModel
		picked := ui.NewSignal("")
		body := func() {
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(4)).Children(func() {
				line := func(text func() string, ink bool) {
					ui.Text(text).Selectable().Style(
						s.FontSize(metaSize(app)), s.LineHeight(1.45), s.Wrap(true),
						s.TextColor(func() s.Color {
							if ink {
								return app.Palette.Get().Ink
							}
							return app.Palette.Get().Subtle
						}),
					)
				}
				switch {
				case told:
				case isModel:
					line(func() string { return lost }, true)
				case shown:
					line(func() string { return i18n.T("rewind.turnFailed") }, true)
				default:
					line(func() string { return fmt.Sprintf(i18n.T("rewind.turnFailedSaid"), k.err) }, true)
				}
				if ran > 0 {
					line(func() string { return fmt.Sprintf(i18n.T("rewind.turnFailedRan"), ran) }, false)
				}
				now := ui.NewSignal("")
				line(func() string {
					switch {
					case now.Get() != "":
						return fmt.Sprintf(i18n.T("rewind.turnModelNow"), now.Get())
					case isModel:
						return i18n.T("rewind.turnFailedPick")
					}
					return i18n.T("rewind.turnFailedNext")
				}, false)
				ui.Row().Style(s.Gap(8), s.Padding(4, 0, 0, 0), s.Align(s.Center)).Children(func() {
					if m.chatsAsBot(session.id) {
						botModelPick(app, session.id, cmp.Or(session.tabID, session.liveTabID), picked, now)
					}
					if sent != "" {
						kit.Button(app, kit.ButtonProps{
							Key: "chat-send-again", Label: func() string { return i18n.T("rewind.turnSendAgain") },
							Disabled: func() bool { return sending.Get() },
							OnClick:  again,
						})
					}
				})
			})
		}
		// The failed message is a sibling row in rove-web: keep that distance.
		if told {
			box.Style(s.Width(s.Fill), s.Padding(16, 0, 8, 24)).Children(body)
			return
		}
		box.Style(s.Width(s.Fill), s.Padding(24, 0, 8, 0)).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Start)).Children(func() {
				ui.Box().Style(
					s.Width(8), s.Height(8), s.Radius(4), s.Margin(6, 4, 0, 4),
					s.Background(func() s.Color { return app.Palette.Get().Error }),
				)
				body()
			})
		})
	})
}

// botModelPick changes a bot's model where it failed.
func botModelPick(app *state.App, taskID, tabID string, picked, now *ui.Signal[string]) {
	ids := ui.NewSignalFunc([]string(nil), slices.Equal)
	labels := map[string]string{}
	current := ""
	type reply struct {
		Model  string `json:"model"`
		Models []struct {
			ID    string `json:"id"`
			Label string `json:"label"`
		} `json:"models"`
	}
	args := map[string]any{"taskId": taskID, "tabId": tabID}
	kit.Go(app, 20*time.Second, "session.model", args, func(r reply, err error) {
		if err != nil {
			return
		}
		list := make([]string, 0, len(r.Models))
		for _, mod := range r.Models {
			list = append(list, mod.ID)
			labels[mod.ID] = cmp.Or(mod.Label, mod.ID)
		}
		current = r.Model
		picked.Set(r.Model)
		ids.Set(list)
	})
	ui.Show(func() bool { return len(ids.Get()) > 0 }, func() {
		sel := ui.SelectNamed(picked, ids, func(id string) string { return cmp.Or(labels[id], id) })
		sel.Key("chat-failed-model").Label(func() string { return i18n.T("rewind.botModel") }).Style(kit.Select(app))
		c := ui.Current()
		sel.OnChange(func() {
			id, from := picked.Peek(), current
			if id == current {
				return
			}
			current = id
			kit.Go(app, 20*time.Second, "bots.setModel", map[string]any{"taskId": taskID, "tabId": tabID, "model": id},
				func(_ struct{}, err error) {
					if err != nil {
						current = from
						picked.Set(from)
						kit.ToastError(c, err)
						return
					}
					now.Set(cmp.Or(labels[id], id))
				})
		})
	}, func() {})
}
