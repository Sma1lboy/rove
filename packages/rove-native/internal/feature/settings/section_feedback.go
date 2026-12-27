package settings

import (
	"context"
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"rove-native/internal/kit"
	"strconv"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func init() {
	registerSection(sectionDef{
		id:     "feedback",
		icon:   "message",
		view:   feedbackView,
		search: feedbackSearch,
	})
}

func feedbackSearch() []searchRow {
	return []searchRow{
		{id: "feedback.form", labelKey: "settings.section.feedback", hintKey: "settings.desc.feedback", keywords: "feedback bug idea question issue github report 反馈"},
	}
}

type feedbackReply struct {
	Filed  bool   `json:"filed"`
	URL    string `json:"url"`
	Number int    `json:"number"`
	Hint   string `json:"hint"`
}

type feedbackDraft struct {
	Kind string `json:"kind"`
	Text string `json:"text"`
}

type feedbackState struct {
	m            *model
	kind         *ui.Signal[string]
	text         *ui.Signal[string]
	busy         *ui.Signal[bool]
	reply        *ui.Signal[*feedbackReply]
	reportFailed *ui.Signal[bool]
	saved        feedbackDraft
}

func feedbackFor(m *model) *feedbackState {
	return m.stateOf("feedback", func() any {
		draft := loadFeedbackDraft(m.app)
		return &feedbackState{
			m:            m,
			kind:         ui.NewSignal(draft.Kind),
			text:         ui.NewSignal(draft.Text),
			busy:         ui.NewSignal(false),
			reply:        ui.NewSignal[*feedbackReply](nil),
			reportFailed: ui.NewSignal(false),
			saved:        draft,
		}
	}).(*feedbackState)
}

func feedbackDraftPath(app *state.App) string {
	if app.StateDir == "" {
		return ""
	}
	return filepath.Join(app.StateDir, "feedback-draft.json")
}

func loadFeedbackDraft(app *state.App) feedbackDraft {
	draft := feedbackDraft{}
	if path := feedbackDraftPath(app); path != "" {
		if data, err := os.ReadFile(path); err == nil {
			_ = json.Unmarshal(data, &draft)
		}
	}
	switch draft.Kind {
	case "bug", "idea", "question":
	default:
		draft.Kind = "bug"
	}
	return draft
}

func (st *feedbackState) saveDraft() {
	draft := feedbackDraft{Kind: st.kind.Peek(), Text: st.text.Peek()}
	path := feedbackDraftPath(st.m.app)
	if path == "" || draft == st.saved {
		return
	}
	data, err := json.Marshal(draft)
	if err == nil {
		err = os.MkdirAll(filepath.Dir(path), 0o700)
	}
	if err == nil {
		err = os.WriteFile(path, data, 0o600)
	}
	if err != nil {
		log.Printf("[rove-native] feedback draft: %v", err)
		return
	}
	st.saved = draft
}

func (st *feedbackState) clear(sent string) {
	if st.text.Peek() != sent {
		return
	}
	st.text.Set("")
	st.kind.Set("bug")
	st.saveDraft()
}

func feedbackTitle(text string) string {
	line, _, _ := strings.Cut(strings.TrimSpace(text), "\n")
	line = strings.TrimSpace(line)
	if runes := []rune(line); len(runes) > 120 {
		return strings.TrimSpace(string(runes[:119])) + "…"
	}
	return line
}

func (st *feedbackState) file() {
	text := st.text.Peek()
	body := strings.TrimSpace(text)
	if st.busy.Peek() || body == "" {
		return
	}
	st.busy.Set(true)
	st.reply.Set(nil)
	st.reportFailed.Set(false)
	args := map[string]any{"title": feedbackTitle(body), "body": body, "kind": st.kind.Peek()}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()
		var reply feedbackReply
		err := st.m.app.Client.Request(ctx, "feedback.send", args, &reply)
		st.m.app.Post(func() {
			st.busy.Set(false)
			if err != nil {
				kit.Toast(st.m.ctx, "error", errorText(err))
				return
			}
			st.reply.Set(&reply)
			if reply.Filed {
				st.clear(text)
			}
		})
	}()
}

func (st *feedbackState) draftIssue() {
	if st.busy.Peek() {
		return
	}
	st.busy.Set(true)
	st.reportFailed.Set(false)
	text := st.text.Peek()
	prompt := i18n.Peek("settings.feedback.reportPrompt")
	if body := strings.TrimSpace(text); body != "" {
		prompt += "\n\n" + tfp("settings.feedback.reportGiven", "kind", st.kind.Peek(), "text", body)
	}
	askAgent(st.m.app, prompt, func(err error) {
		st.busy.Set(false)
		if err != nil {
			st.reportFailed.Set(true)
			return
		}
		st.clear(text)
	})
}

func feedbackView(app *state.App, m *model) {
	sz := typeScale(app)
	st := feedbackFor(m)
	cancelSave := func() {}
	ui.Watch(func() feedbackDraft { return feedbackDraft{Kind: st.kind.Get(), Text: st.text.Get()} }, func(_, _ feedbackDraft) {
		cancelSave()
		if m.ctx != nil {
			cancelSave = m.ctx.After(500*time.Millisecond, st.saveDraft)
		}
	})
	ui.OnCleanup(func() {
		cancelSave()
		st.saveDraft()
	})
	note := func(key string) {
		codeText(app, tr(key)).Style(
			s.FontSize(sz.Meta), s.Wrap(true), s.LineHeight(theme.BodyLineHeight),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	}
	form := ui.Column().Style(
		s.Width(s.Fill), s.Gap(12), s.Radius(6),
		s.Background(func() s.Color {
			if m.highlight.Get() == "feedback.form" {
				return app.Palette.Get().AccentSoft
			}
			return s.Transparent
		}),
	).Key("setting:feedback.form").Children(func() {
		note("settings.feedback.hint")
		area := ui.TextArea(st.text)
		area.Placeholder(tr("settings.feedback.prompt"))
		area.Lines(4, 14)
		area.Label(tr("settings.feedback.prompt")).Key("feedback-text").Style(
			inputStyle(app), s.Height(s.Auto), s.Width(s.Fill), s.MinHeight(96), s.Padding(8, 10),
			s.LineHeight(theme.BodyLineHeight),
		)
		feedbackOutcome(app, st)
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Justify(s.SpaceBetween)).Children(func() {
			segmentedChoice(app, "feedback.kind", func() []string { return []string{"bug", "idea", "question"} },
				labelOfT("settings.feedback."), st.kind.Get, st.kind.Set)
			ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
				settingButton(app, "feedback-submit", tr("settings.feedback.fileAsIs"), false,
					func() bool { return st.busy.Get() || strings.TrimSpace(st.text.Get()) == "" }, st.file)
				settingButton(app, "feedback-draft", tr("settings.feedback.draft"), true, st.busy.Get, st.draftIssue)
			})
		})
		note("settings.feedback.note")
	})
	registerRowRef(app, "feedback.form", &form)
}

func feedbackOutcome(app *state.App, st *feedbackState) {
	ui.Dynamic(func() {
		reply, failed := st.reply.Get(), st.reportFailed.Get()
		if reply == nil && !failed {
			return
		}
		ui.RichText(func() {
			if failed {
				ui.Text(tr("settings.feedback.reportFailed"))
				return
			}
			label := func() string { return i18n.T("settings.feedback.openLink") }
			if reply.Filed {
				ui.Text(func() string { return tf("settings.feedback.sent", "number", strconv.Itoa(reply.Number)) + " " })
				label = func() string { return reply.URL }
			} else {
				ui.Text(func() string { return tf("settings.feedback.notFiled", "hint", reply.Hint) + " " })
			}
			if strings.HasPrefix(reply.URL, "https://") {
				ui.Link(label, reply.URL)
			}
		}).Style(
			s.FontSize(typeScale(app).Meta), s.Wrap(true), s.LineHeight(theme.BodyLineHeight),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	})
}
