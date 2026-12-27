package sessions

import (
	"slices"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/feature/convsearch"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

// listedSaid keeps the hits and skips of the sessions this page can list, and
// reports whether the section has anything to show.
func listedSaid(st convsearch.State, listed map[string]bool) (convsearch.State, bool) {
	st.Matches = slices.DeleteFunc(slices.Clone(st.Matches), func(h convsearch.Hit) bool { return !listed[h.TaskID] })
	st.Skipped = slices.Clone(st.Skipped)
	st.Skipped = slices.DeleteFunc(st.Skipped, func(skip convsearch.Skip) bool { return !listed[skip.TaskID] })
	switch st.Kind {
	case convsearch.Idle:
		return st, false
	case convsearch.Done:
		return st, st.Waiting || len(st.Matches) > 0 || st.Truncated || len(st.Skipped) > 0 || len(st.NotSearched) > 0
	}
	return st, true
}

func projectSaid(app *state.App, r *feature.Registry, st convsearch.State, scoped bool) {
	ui.Column().Style(s.Width(s.Fill), s.Gap(4), s.PaddingTop(12)).Children(func() {
		ui.Text(func() string { return i18n.T("convsearch.inConversations") }).Style(
			s.FontSize(kit.Type(app).Meta()), s.FontWeight(s.Medium), s.Padding(0, 8),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		for _, hit := range st.Hits() {
			h := hit
			hovered := ui.NewSignal(false)
			ui.Box().Key("project-"+h.Key()).Role(ui.RoleButton).Label(h.Title).Style(
				s.Width(s.Fill), s.Padding(8), s.Radius(8), s.Cursor(s.CursorPointer),
				s.Background(func() s.Color {
					if hovered.Get() {
						return app.Palette.Get().Hover
					}
					return s.Transparent
				}),
			).OnHover(hovered.Set).OnClick(func() { convsearch.Open(app, r, h) }).Children(func() {
				convsearch.Row(app, h, st.Query, scoped)
			})
		}
		ui.Box().Style(s.Width(s.Fill), s.Padding(4, 8), s.Gap(4)).Children(func() {
			for _, note := range convsearch.Notes(st) {
				convsearch.Note(app, note, st.Kind == convsearch.Failed)
			}
		})
	})
}
