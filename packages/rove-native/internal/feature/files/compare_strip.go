package files

import (
	"strconv"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func AttemptsStrip(app *state.App) {
	ui.DynamicOn(func() string {
		id := app.Selected.Get()
		key := id + "|" + i18n.T("files.compare.strip")
		for _, r := range app.Payload.Get().Tasks {
			if r.ID == id {
				for _, a := range compareRound(app.Payload.Get().Tasks, r.GroupID) {
					key += "|" + a.ID + compareStatusCue(a) + strconv.FormatBool(a.Kept)
				}
			}
		}
		return key
	}, func(string) {
		id := app.Selected.Peek()
		rows := app.Payload.Peek().Tasks
		group := ""
		for _, r := range rows {
			if r.ID == id {
				group = r.GroupID
			}
		}
		round := compareRound(rows, group)
		if len(round) < 2 {
			return
		}
		sz := typeScale(app)
		pill := func(key string, run func()) ui.Element {
			return ui.ButtonBase().Key(key).OnClick(run).Style(
				s.Height(24), s.Padding(0, 8), s.Gap(6), s.Radius(999), s.Cursor(s.CursorPointer),
				s.Hover(s.Background(s.Palette.SurfaceHover)),
			)
		}
		ui.Row().Label(func() string { return i18n.T("files.compare.menu") }).
			Style(s.Width(s.Fill), s.Wrap(true), s.Align(s.Center), s.Gap(8), s.Padding(4, 8)).Children(func() {
			for i, row := range round {
				_, tone := compareLook(row)
				name := row.Label
				if row.Engine != nil && row.Engine.Name != "" {
					name = row.Engine.Name
				}
				text := strconv.Itoa(i+1) + " " + name
				if row.Kept {
					text += " ✓"
				}
				btn := pill("attempt-"+row.ID, func() { app.Select(row.ID) })
				btn.Children(func() {
					ui.Box().Style(s.Width(8), s.Height(8), s.Radius(999),
						s.Background(func() s.Color { return tone(app.Palette.Get()) }))
					ui.Text(text).Style(s.FontSize(sz.Meta), s.SingleLine(true),
						compareInk(app, func(p theme.Palette) s.Color {
							if row.ID == id {
								return p.Accent
							}
							return p.Muted
						}))
				})
			}
			ui.Box().Style(s.Grow(1))
			link := pill("attempts-compare", func() {
				app.PageArg.Set(group)
				app.Page.Set("compare")
			})
			link.Children(func() {
				ui.Text(i18n.Peek("files.compare.strip")).Style(s.FontSize(sz.Meta),
					compareInk(app, func(p theme.Palette) s.Color { return p.Accent }))
			})
		})
	})
}
