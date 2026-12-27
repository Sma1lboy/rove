package chat

import (
	"cmp"
	"fmt"
	"regexp"
	"slices"
	"strings"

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
func (m *Model) turnError(e *Entry) string {
	lv, entries := m.Live.Get(), m.Entries.Get()
	live := lv.Live
	if live == nil || live.Error == "" || live.Working || live.Ask != nil || len(entries) == 0 || entries[len(entries)-1] != e {
		return ""
	}
	// A message already on its way again hides the old failure.
	if e.Pending {
		return ""
	}
	return live.Error
}

func failedTurnRow(app *state.App, m *Model, e *Entry) {
	ui.DynamicOn(func() string { return m.turnError(e) }, func(errText string) {
		session := m.current()
		if errText == "" || session == nil {
			return
		}
		sent, ran := "", 0
		for i, b := range slices.Backward(session.baseEntries) {
			if b.Role != "user" {
				continue
			}
			sent = strings.TrimSpace(promptWithFiles(b.Text.Peek(), b.Attachments))
			for _, later := range session.baseEntries[i+1:] {
				ran += len(later.Tools.Peek())
			}
			break
		}
		shown := e.Role == "system" && e.Text.Peek() == errText
		lost, isModel := modelFailureLine(errText)
		sending := ui.NewSignal(false)
		line := func(text string, ink bool) {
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
		ui.Column().Key("chat-failed-turn").Style(s.Width(s.Fill), s.Gap(4), s.Padding(8, 0, 0, 0)).Children(func() {
			switch {
			case isModel && shown:
			case isModel:
				line(lost, true)
			case shown:
				line(i18n.T("rewind.turnFailed"), true)
			default:
				line(fmt.Sprintf(i18n.T("rewind.turnFailedSaid"), errText), true)
			}
			if ran > 0 {
				line(fmt.Sprintf(i18n.T("rewind.turnFailedRan"), ran), false)
			}
			if isModel {
				line(i18n.T("rewind.turnFailedPick"), false)
			} else {
				line(i18n.T("rewind.turnFailedNext"), false)
			}
			if sent == "" {
				return
			}
			ui.Row().Style(s.Gap(8), s.Padding(4, 0, 0, 0)).Children(func() {
				kit.Button(app, kit.ButtonProps{
					Key: "chat-send-again", Label: func() string { return i18n.T("rewind.turnSendAgain") },
					Disabled: func() bool { return sending.Get() },
					OnClick: func() {
						sending.Set(true)
						m.SendText(session.id, cmp.Or(session.tabID, session.liveTabID), sent, func(err error) {
							if err != nil {
								sending.Set(false)
							}
						})
					},
				})
			})
		})
	})
}
