package convsearch

import (
	"strconv"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/feature/chat"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

// Open selects the hit's task and tab, shows the chat and jumps to the message.
// ShowChat brings a tab's chat forward. The app wires it to the workspace, which
// itself builds on the session list that searches here.
var ShowChat = func(app *state.App, r *feature.Registry, taskID, tabID string) {}

func Open(app *state.App, r *feature.Registry, h Hit) {
	app.Select(h.TaskID)
	ShowChat(app, r, h.TaskID, h.TabID)
	chat.OpenAt(app, r, chat.Jump{TaskID: h.TaskID, TabID: h.TabID, SessionID: h.SessionID, Role: h.Role, At: h.At, Snippet: h.Snippet})
}

func place(app *state.App, h Hit, scoped bool) string {
	machine, repo, archived := h.Machine, "", false
	for _, t := range app.Tasks.Get() {
		if t.ID == h.TaskID {
			repo, archived = t.Repo, t.Archived
			if t.Machine != nil {
				machine = t.Machine.Label
			}
		}
	}
	for _, t := range app.Payload.Get().Archived {
		if t.ID == h.TaskID {
			repo, archived = t.Repo, true
		}
	}
	repo = strings.TrimRight(repo, "/")
	var parts []string
	workspaceName := repo[strings.LastIndex(repo, "/")+1:]
	if scoped {
		workspaceName = ""
	}
	for _, part := range []string{machine, workspaceName} {
		if part != "" {
			parts = append(parts, part)
		}
	}
	if archived {
		parts = append(parts, i18n.T("sessions.archived"))
	}
	if h.SessionID != "" {
		parts = append(parts, i18n.T("earlier.label"))
	}
	return strings.Join(parts, " · ")
}

// Row is the content of one hit; the caller draws the row around it. scoped
// leaves out the workspace, for a list that holds one workspace.
func Row(app *state.App, h Hit, query string, scoped bool) {
	sz := kit.Type(app)
	muted := s.TextColor(func() s.Color { return app.Palette.Get().Muted })
	meta := s.FontSize(sz.Meta)
	ui.Column().Style(s.Width(s.Fill), s.MinWidth(0), s.Gap(2)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Text(h.Title).Style(
				s.FontSize(sz.Body), s.SingleLine(true), s.Grow(1), s.MinWidth(0),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			who := "convsearch.agent"
			if h.Role == "user" {
				who = "convsearch.you"
			}
			label := i18n.T(who)
			if at := parsed(h.At); !at.IsZero() {
				label += " · " + kit.Age(float64(time.Since(at).Milliseconds()))
			}
			ui.Text(label).Style(meta, muted, s.SingleLine(true), s.NoShrink(true))
		})
		if where := place(app, h, scoped); where != "" {
			ui.Text(where).Style(meta, muted, s.SingleLine(true))
		}
		ui.Spans(func() []ui.Span {
			pal := app.Palette.Get()
			parts := markWords(flat(h.Snippet), query)
			spans := make([]ui.Span, 0, len(parts))
			for i, part := range parts {
				span := ui.Span{Text: part}
				if i%2 == 1 {
					span.Style = s.Of(s.TextColor(pal.Ink), s.Background(pal.Accent.Alpha(0.25)), s.Radius(2))
				}
				if part != "" {
					spans = append(spans, span)
				}
			}
			return spans
		}).Style(meta, muted, s.Width(s.Fill), s.Wrap(true))
	})
}

// Notes lists what a finished, running or failed search has to say besides its hits.
func Notes(st State) []string {
	switch st.Kind {
	case Searching:
		return []string{i18n.T("convsearch.searching")}
	case Failed:
		return []string{st.Message}
	case Done:
	default:
		return nil
	}
	var out []string
	switch {
	case st.Waiting:
		out = append(out, i18n.T("convsearch.searching"))
	case len(st.Matches) == 0:
		out = append(out, strings.Replace(i18n.T("convsearch.none"), "{query}", st.Query, 1))
	}
	if st.Truncated {
		out = append(out, i18n.T("convsearch.truncated"))
	}
	if n := len(st.Skipped); n > 0 {
		out = append(out, strings.Replace(i18n.T("convsearch.skipped"), "{count}", strconv.Itoa(n), 1))
	}
	if len(st.NotSearched) > 0 {
		var missed []string
		for _, m := range st.NotSearched {
			key := "convsearch.noAnswer"
			if m.Reason == "too-old" {
				key = "convsearch.tooOld"
			}
			missed = append(missed, strings.Replace(i18n.T(key), "{machine}", m.Machine, 1))
		}
		out = append(out, strings.Replace(i18n.T("convsearch.notSearched"), "{machines}", strings.Join(missed, ", "), 1))
	}
	return out
}

// Note draws one line of Notes.
func Note(app *state.App, text string, failed bool) {
	ui.Text(text).Role(ui.RoleStatus).Style(
		s.FontSize(kit.Type(app).Meta), s.Wrap(true), s.Width(s.Fill),
		s.TextColor(func() s.Color {
			if failed {
				return app.Palette.Get().Error
			}
			return app.Palette.Get().Muted
		}),
	)
}
