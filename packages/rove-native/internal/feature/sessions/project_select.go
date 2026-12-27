package sessions

import (
	"maps"
	"slices"
	"strconv"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/archiveflow"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func (p *projectPage) pick(on bool) {
	p.picking.Set(on)
	p.chosen.Set(map[string]bool{})
}

func (p *projectPage) toggle(id string) {
	next := maps.Clone(p.chosen.Peek())
	if next[id] {
		delete(next, id)
	} else {
		next[id] = true
	}
	p.chosen.Set(next)
}

func (p *projectPage) choose(app *state.App, r projectRow) {
	switch {
	case !p.picking.Peek():
		app.Select(r.ID)
	case !r.Archived:
		p.toggle(r.ID)
	}
}

func (p *projectPage) archiveChosen(app *state.App) {
	archiveflow.Request(app, slices.Sorted(maps.Keys(p.chosen.Peek())), func() { p.pick(false) })
}

func projectSelectButtons(app *state.App, a *actions, p *projectPage, sz theme.TypeScale) {
	button := func(key string, label func() string, fill, ink func() s.Color, onClick func()) {
		ui.ButtonBase().Style(
			s.Height(32), s.Padding(0, 12), s.Radius(8), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center),
			s.Cursor(s.CursorPointer), s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Background(fill),
		).OnClick(onClick).Key(key).Label(label).Children(func() {
			ui.Text(label).Style(s.FontSize(sz.Meta), s.SingleLine(true), s.TextColor(ink))
		})
	}
	ink := func() s.Color { return app.Palette.Get().Ink }
	ui.Show(func() bool { return p.picking.Get() && len(p.chosen.Get()) > 0 }, func() {
		button("project-archive",
			func() string { return i18n.T("sessions.menuArchive") + " " + strconv.Itoa(len(p.chosen.Get())) },
			func() s.Color { return app.Palette.Get().Accent },
			func() s.Color { return app.Palette.Get().Paper },
			func() { p.archiveChosen(app) })
	}, func() {})
	button("project-pick",
		func() string {
			if p.picking.Get() {
				return i18n.T("sessions.cancel")
			}
			return i18n.T("sessions.select")
		},
		func() s.Color { return s.Transparent }, ink,
		func() { p.pick(!p.picking.Peek()) })
}

func projectCheckbox(app *state.App, p *projectPage, id string) {
	checked := func() bool { return p.chosen.Get()[id] }
	ui.Box().Style(
		s.Width(16), s.Height(16), s.Radius(4), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center),
		s.BorderWidth(1),
		s.BorderColor(func() s.Color {
			if checked() {
				return app.Palette.Get().Accent
			}
			return app.Palette.Get().LineActive
		}),
		s.Background(func() s.Color {
			if checked() {
				return app.Palette.Get().Accent
			}
			return s.Transparent
		}),
	).Children(func() {
		ui.Show(checked, func() {
			icons.Icon("check").Style(s.Width(11), s.Height(11), s.TextColor(func() s.Color { return app.Palette.Get().Paper }))
		}, func() {})
	})
}
