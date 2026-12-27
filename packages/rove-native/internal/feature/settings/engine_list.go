package settings

import (
	"encoding/json"
	"slices"
	"strconv"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type engineDrag struct{ id string }

func engineKey(e engineInfo) string {
	raw, _ := json.Marshal(e)
	return e.ID + string(raw)
}

func (es *engineState) enginesWhere(listed bool) []engineInfo {
	var out []engineInfo
	for _, e := range es.ordered() {
		if e.listed() == listed {
			out = append(out, e)
		}
	}
	return out
}

func engineCard(app *state.App, build func()) ui.Element {
	return ui.Column().Style(
		s.Width(s.Fill), s.Radius(12), s.Overflow(s.Clip),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(build)
}

func enginesBody(app *state.App, m *model, es *engineState) {
	sz := kit.Type(app)
	listed := func() []engineInfo { return es.enginesWhere(true) }
	absent := func() []engineInfo { return es.enginesWhere(false) }

	listCol := ui.Column().Style(s.Width(s.Fill)).Children(func() {
		engineCard(app, func() {
			ui.Show(func() bool { return len(listed()) == 0 }, func() {
				ui.Row().Style(s.Width(s.Fill), s.Padding(12, 16)).Children(func() {
					ui.Text(tr("settings.engines.empty")).Style(
						s.FontSize(sz.Meta),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
			}, func() {
				ui.For(listed, engineKey, func(e engineInfo) {
					engineRow(app, es, e)
				})
			})
		})
		ui.Text(func() string {
			sep := ""
			if i18n.Peek("settings.engines.cancel") == "Cancel" {
				sep = " "
			}
			return i18n.T("settings.engines.hint") + sep + i18n.T("settings.engines.orderHint")
		}).Style(
			s.FontSize(sz.Meta), s.Padding(8, 16, 0, 16), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	})
	registerRowRef(app, "engines.list", &listCol)

	checkHighlight := func(v string) {
		id, ok := strings.CutPrefix(v, "engines.item:")
		if !ok {
			return
		}
		for _, e := range es.data.Peek().Engines {
			if e.ID == id && !e.listed() {
				es.absentOpen.Set(true)
				return
			}
		}
	}
	checkHighlight(m.highlight.Peek())
	ui.Watch(func() string { return m.highlight.Get() }, func(v, _ string) { checkHighlight(v) })

	ui.Show(func() bool { return len(absent()) > 0 }, func() {
		absentGroup(app, es, absent)
	}, func() {})
	integrationsSection(app, es)
	skillSection(app, es)
	settingGroupFoot(app, "settings.engines.permissionTitle", tr("settings.engines.permissionBypassHint"), func() {
		m.toggleRow(app, "engines.permissionBypass", "settings.engines.permissionBypass", "", "permissionBypass", true)
	})
	botEndpointView(app, m)
}

func engineRow(app *state.App, es *engineState, e engineInfo) {
	sz := kit.Type(app)
	hovered := ui.NewSignal(false)
	expanded := func() bool { return es.expanded.Get() == e.ID }
	toggle := func() {
		if es.expanded.Peek() == e.ID {
			es.expanded.Set("")
		} else {
			es.expanded.Set(e.ID)
		}
		es.editOpen.Set(false)
	}
	missing := e.BinaryFound != nil && !*e.BinaryFound
	enabledSig := ui.NewSignal(e.Enabled)
	ui.Watch(enabledSig.Get, func(v, _ bool) {
		if v != e.Enabled {
			es.run("engine.setEnabled", map[string]any{"id": e.ID, "enabled": v}, nil)
		}
	})
	first := func() bool {
		list := es.enginesWhere(true)
		return len(list) > 0 && list[0].ID == e.ID
	}
	position := func(id string) int {
		return slices.IndexFunc(es.enginesWhere(true), func(x engineInfo) bool { return x.ID == id })
	}
	col := ui.Column().Style(s.Width(s.Fill)).Children(func() {
		ui.Show(func() bool { return !first() }, func() { rowDivider(app) }, func() {})
		dragging := ui.NewSignal(false)
		lift := ui.AnimateTo(func() float32 {
			if dragging.Get() {
				return 1
			}
			return 0
		}, ui.Animation{Duration: 120 * time.Millisecond})
		row := ui.Row().Style(
			s.Width(s.Fill), s.MinHeight(72), s.Padding(12, 16), s.Gap(12), s.Align(s.Center),
			s.Radius(8),
			s.Scale(func() float32 { return 1 + 0.015*lift.Get() }),
			s.Background(func() s.Color { return app.Palette.Get().Accent.Alpha(0.14 * lift.Get()) }),
		).
			OnHover(hovered.Set).Drag(engineDrag{e.ID}).OnDragging(func(on bool) {
			dragging.Set(on)
			if on {
				es.expanded.Set("")
				es.editOpen.Set(false)
			}
		}).
			DragLook(
				s.Opacity(1), s.Background(s.Palette.Surface), s.Radius(8),
				s.Shadow(s.BoxShadow{Y: 4, Blur: 12, Color: s.RGBA(0, 0, 0, 0.25)}),
			).OnDrop(func(v engineDrag, _ ui.Point) { es.moveTo(v.id, position(e.ID)) }).
			PopoverMenu(func(menu *ui.Menu) {
				at := position(e.ID)
				menu.Item(i18n.Peek("settings.engines.moveTop")).OnClick(func() { es.moveTo(e.ID, 0) })
				menu.Item(i18n.Peek("settings.engines.moveUp")).OnClick(func() { es.moveTo(e.ID, at-1) })
				menu.Item(i18n.Peek("settings.engines.moveDown")).OnClick(func() { es.moveTo(e.ID, at+1) })
			})
		row.Children(func() {
			ui.Row().Style(s.Grow(1), s.MinWidth(0), s.Gap(12), s.Align(s.Center), s.Cursor(s.CursorPointer)).
				OnClick(toggle).Key("engine-open:" + e.ID).Role(ui.RoleButton).Label(e.Name).Expanded(expanded).
				Children(func() {
					engineIconView(app, es, e, 28)
					ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(4)).Children(func() {
						ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
							ui.Text(e.Name).Style(
								s.FontSize(sz.Body), s.FontWeight(s.Medium), s.SingleLine(true),
								s.TextColor(func() s.Color {
									if e.Enabled {
										return app.Palette.Get().Ink
									}
									return app.Palette.Get().Muted
								}),
							)
							sub := ""
							if e.RenamedFrom != nil && *e.RenamedFrom != "" {
								sub = *e.RenamedFrom
							}
							if sub != "" || e.Custom {
								ui.Text(func() string {
									if sub != "" {
										return sub
									}
									return i18n.T("settings.engines.customTag")
								}).Style(
									s.FontSize(sz.Meta), s.SingleLine(true),
									s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
								)
							}
						})
						key, tone := engineHealthOf(e)
						ui.Row().Style(s.Align(s.Center), s.Gap(6)).Children(func() {
							ui.Box().Style(
								s.Width(6), s.Height(6), s.Radius(3),
								s.Background(func() s.Color { return toneColor(app, tone) }),
							)
							ui.Text(tr(key)).Style(
								s.FontSize(sz.Meta), s.SingleLine(true),
								s.TextColor(func() s.Color {
									if tone == toneError {
										return app.Palette.Get().Error
									}
									return app.Palette.Get().Muted
								}),
							)
						})
					})
				})
			switch {
			case e.IsDefault:
				defaultPill(app, "settings.engines.defaultMark")
			case e.CanBeDefault && !missing:
				ui.Show(hovered.Get, func() {
					ui.Row().Style(
						s.Padding(2, 10), s.Radius(12), s.Cursor(s.CursorPointer), s.BorderWidth(1),
						s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
						s.Hover(s.Background(s.Palette.SurfaceHover)),
					).OnClick(func() { es.run("engine.setDefault", map[string]any{"id": e.ID}, nil) }).
						Key("engine-default:" + e.ID).Role(ui.RoleButton).
						Label(func() string { return tf("settings.engines.default", "name", e.Name) }).Children(func() {
						ui.Text(tr("settings.engines.makeDefault")).Style(
							s.FontSize(sz.Meta), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					})
				}, func() {})
			}
			if !missing {
				ui.Switch(enabledSig, "").Key("engine-toggle:" + e.ID).
					Label(func() string { return tf("settings.engines.enabled", "name", e.Name) })
			}
			ui.Box().Style(s.Width(16), s.Height(16), s.Cursor(s.CursorPointer)).OnClick(toggle).Children(func() {
				ui.Dynamic(func() {
					name := "chevron-right"
					if expanded() {
						name = "chevron-down"
					}
					navIcon(name).Style(
						s.Width(16), s.Height(16),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
			})
		})
		ui.Show(expanded, func() {
			engineDetail(app, es, e)
		}, func() {})
	})
	registerRowRef(app, "engines.item:"+e.ID, &col)
}

func defaultPill(app *state.App, key string) {
	ui.Box().Style(
		s.Padding(2, 10), s.Radius(12),
		s.Background(func() s.Color { return app.Palette.Get().AccentSoft }),
	).Children(func() {
		ui.Text(tr(key)).Style(
			s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
		)
	})
}

func toneColor(app *state.App, tone engineTone) s.Color {
	p := app.Palette.Get()
	switch tone {
	case toneReady:
		return p.Success
	case toneAttention:
		return p.Warning
	case toneError:
		return p.Error
	default:
		return p.Subtle
	}
}

func absentGroup(app *state.App, es *engineState, absent func() []engineInfo) {
	sz := kit.Type(app)
	label := func() string {
		return tf("settings.engines.notInstalledCount", "count", strconv.Itoa(len(absent())))
	}
	ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
		head := ui.Row().Style(
			s.Width(s.Fill), s.MinHeight(28), s.Padding(0, 16), s.Gap(6), s.Align(s.Center),
			s.Cursor(s.CursorPointer), s.Radius(8), s.Hover(s.Background(s.Palette.SurfaceHover)),
		).OnClick(func() { es.absentOpen.Set(!es.absentOpen.Peek()) }).Key("engines-absent-toggle").
			Role(ui.RoleButton).Label(label).Expanded(es.absentOpen.Get).Children(func() {
			ui.Dynamic(func() {
				name := "chevron-right"
				if es.absentOpen.Get() {
					name = "chevron-down"
				}
				navIcon(name).Style(
					s.Width(14), s.Height(14), s.Shrink(0),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			})
			ui.Text(label).Style(s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
		})
		registerRowRef(app, "engines.absent", &head)
		ui.Show(es.absentOpen.Get, func() {
			engineCard(app, func() {
				ui.For(absent, engineKey, func(e engineInfo) {
					withDivider(app, func() bool {
						list := absent()
						return len(list) > 0 && list[0].ID == e.ID
					}, func() { engineAbsentRow(app, es, e) })
				})
			})
		}, func() {})
	})
}

func engineAbsentRow(app *state.App, es *engineState, e engineInfo) {
	sz := kit.Type(app)
	row := ui.Row().Style(s.Width(s.Fill), s.Padding(12, 16), s.Gap(12), s.Align(s.Center)).Children(func() {
		engineIconView(app, es, e, 28)
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
			ui.Text(e.Name).Style(
				s.FontSize(sz.Body), s.FontWeight(s.Medium), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			if e.Install != nil && *e.Install != "" {
				cmd := *e.Install
				ui.Text(func() string { return cmd }).Style(
					s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			}
		})
		if e.Install != nil && *e.Install != "" {
			cmd := *e.Install
			settingButton(app, "engine-install:"+e.ID, tr("settings.engines.install"), false, nil, func() {
				es.installCommand(cmd)
			})
		}
	})
	registerRowRef(app, "engines.item:"+e.ID, &row)
}
