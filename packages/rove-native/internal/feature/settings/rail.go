package settings

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

var sectionIcons = map[string]string{
	"general": "adjustments-horizontal", "appearance": "palette", "notifications": "bell", "keys": "keyboard",
	"engines": "robot", "voice": "microphone", "about": "info-circle", "feedback": "message", "dev": "code",
}

func rail(app *state.App, m *model, field *ui.Element, topInset func() float32) {
	sz := kit.Type(app)
	page := topInset != nil
	col := ui.Column().Style(
		s.Width(224), s.Height(s.Fill), s.MinHeight(0), s.Padding(16, 8), s.Gap(20), s.Shrink(0),
		s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
		s.BorderWidth(0, 1, 0, 0),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	)
	if page {
		col.Style(s.PaddingTop(topInset))
	}
	col.Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
			if page {
				backRow(app, m)
			} else {
				ui.Text(tr("settings.title")).Style(
					s.FontSize(sz.Title), s.FontWeight(s.Semibold), s.LineHeight(theme.BodyLineHeight), s.Padding(0, 8, 2, 8), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			}
			searchField(app, m, field)
		})
		ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.Gap(20)).Children(func() {
				for _, g := range sectionGroups {
					group := g
					var secs []string
					for _, id := range group.sections {
						if registered[id] != nil {
							secs = append(secs, id)
						}
					}
					if len(secs) == 0 {
						continue
					}
					ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
						ui.Text(tr(group.labelKey)).Style(
							s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Padding(0, 8, 4, 8),
							s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
						)
						for _, id := range secs {
							navRow(app, m, id, page)
						}
					})
				}
			})
		})
	})
}

func searchField(app *state.App, m *model, field *ui.Element) {
	ui.Row().Style(
		s.Width(s.Fill), s.Height(controlHeight), s.Radius(8), s.Gap(6), s.Padding(0, 4, 0, 10), s.Align(s.Center),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		navIcon("search").Style(
			s.Width(14), s.Height(14), s.Shrink(0),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		search := ui.TextInput(m.query)
		search.Placeholder(tr("settings.search"))
		search.Label(tr("settings.search"))
		search.Key("settings-search")
		search.OnKey(func(k ui.KeyEvent) bool {
			if k.Mods != 0 {
				return false
			}
			switch k.Key {
			case ui.KeyEscape:
				if m.query.Peek() != "" {
					m.query.Set("")
					return true
				}
			case ui.KeyDown, ui.KeyUp:
				hits := len(m.searchHits())
				if hits == 0 {
					return false
				}
				step := 1
				if k.Key == ui.KeyUp {
					step = -1
				}
				m.picked.Set((m.picked.Peek() + step + hits) % hits)
				return true
			case ui.KeyEnter:
				hits := m.searchHits()
				if i := m.picked.Peek(); i >= 0 && i < len(hits) {
					m.jump(hits[i].section, hits[i].id)
					return true
				}
			}
			return false
		})
		search.Style(
			s.Grow(1), s.MinWidth(0), s.Width(0), s.Height(28), s.Padding(0), s.BorderWidth(0),
			s.Background(s.Transparent), s.FontSize(kit.Type(app).Meta),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		*field = search.Element
		ui.Show(func() bool { return m.query.Get() != "" }, func() {
			kit.IconButton(app, kit.IconButtonProps{Key: "settings-search-clear", Icon: "close", Label: tr("settings.searchClear"), OnClick: func() { m.query.Set("") }, Size: 24, IconSize: 14})
		}, func() {})
	})
}

func backRow(app *state.App, m *model) {
	sz := kit.Type(app)
	ui.Row().Style(
		s.Width(s.Fill), s.MinHeight(32), s.Padding(0, 8), s.Gap(6), s.Align(s.Center), s.Radius(8),
		s.Cursor(s.CursorPointer), s.Hover(s.Background(s.Palette.SurfaceHover)),
	).OnClick(func() { m.back(app) }).
		Key("settings-back").Role(ui.RoleButton).Label(tr("settings.back")).Children(func() {
		navIcon("chevron-left").Style(
			s.Width(16), s.Height(16),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Text(tr("settings.back")).Style(
			s.FontSize(sz.Body), s.FontWeight(s.Medium), s.Grow(1), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	})
}

func navRow(app *state.App, m *model, id string, withIcon bool) {
	sz := kit.Type(app)
	hovered := ui.NewSignal(false)
	active := func() bool { return !m.searching() && m.section.Get() == id }
	ui.Row().Style(
		s.MinHeight(32), s.Width(s.Fill), s.Radius(8), s.Padding(0, 8), s.Gap(8), s.Align(s.Center),
		s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			pal := app.Palette.Get()
			if active() {
				return pal.Menu
			}
			if hovered.Get() {
				return pal.Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).OnClick(func() {
		m.query.Set("")
		m.section.Set(id)
	}).Key("settings-nav:" + id).Role(ui.RoleButton).Label(tr("settings.section." + id)).Children(func() {
		if withIcon {
			navIcon(sectionIcons[id]).Style(
				s.Width(16), s.Height(16), s.Shrink(0),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
		ui.Text(tr("settings.section."+id)).Style(
			s.FontSize(sz.Body), s.Grow(1), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	})
}
