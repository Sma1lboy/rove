package mods

import (
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	shared "rove-native/internal/modshared"
	"rove-native/internal/state"
)

func marketTab(app *state.App, m *Model, reg *feature.Registry) {
	market := m.Market.Peek()
	plugins := m.Plugins.Peek()
	builtins := m.Builtins.Peek()
	busy := m.busy()
	if market.Err != "" {
		ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
			errorLine(app, tf("mods.error", "message", market.Err))
			button(app, "mods-market-retry", func() string { return i18n.T("mods.retry") }, kit.Neutral, nil, m.loadMarket)
		})
	}
	if builtins.Err != "" {
		ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
			errorLine(app, tf("mods.error", "message", builtins.Err))
			button(app, "mods-market-builtins-retry", func() string { return i18n.T("mods.retry") }, kit.Neutral, nil, m.loadBuiltins)
		})
	}
	if !market.Loaded && market.Err == "" {
		noteText(app, i18n.T("mods.loading"))
		return
	}
	var flow *shared.MarketEntry
	for i := range market.Entries {
		if strings.EqualFold(market.Entries[i].Ref, shared.FlowRef) {
			flow = &market.Entries[i]
			break
		}
	}
	flowOn := (flow != nil && flow.Installed) || shared.HasFlow(plugins.Rows)
	var kanban *shared.Builtin
	for i := range builtins.Rows {
		if builtins.Rows[i].ID == "kanban" {
			kanban = &builtins.Rows[i]
			break
		}
	}
	if market.Offline {
		noteText(app, i18n.T("mods.market.offline"))
	}
	wanted := m.Featured.Peek()
	if wanted != "flow" && wanted != "kanban" {
		if flowOn && kanban != nil && !kanban.Installed {
			wanted = "kanban"
		} else {
			wanted = "flow"
		}
	}
	shown := ""
	if (wanted == "flow" && flow != nil) || (wanted == "kanban" && kanban != nil) {
		shown = wanted
	} else if market.Loaded || market.Err != "" {
		if flow != nil {
			shown = "flow"
		} else if kanban != nil {
			shown = "kanban"
		}
	}
	if shown == "flow" && flow != nil {
		flowCard(app, m, *flow, flowOn)
	} else if shown == "kanban" && kanban != nil {
		kanbanFeatureCard(app, m, reg, *kanban, busy)
	}
	sectionLabel(app, i18n.T("mods.also"))
	if market.Loaded && len(market.Entries) == 0 && builtins.Loaded && len(builtins.Rows) == 0 {
		noteText(app, i18n.T("mods.market.empty"))
	}
	ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(12), s.Align(s.Start)).Children(func() {
		if flow != nil && shown != "flow" {
			flowPreviewCard(app, m, flowOn)
		}
		for _, row := range builtins.Rows {
			b := row
			if shown == "kanban" && b.ID == "kanban" {
				continue
			}
			marketBuiltinCard(app, m, b, busy)
		}
		for _, entry := range market.Entries {
			e := entry
			if flow != nil && strings.EqualFold(e.Ref, flow.Ref) {
				continue
			}
			marketEntryCard(app, m, e, busy)
		}
		makeCard(app)
	})
	installFromGithub(app, m, busy)
}

func flowPreviewCard(app *state.App, m *Model, installed bool) {
	ui.Column().Style(
		s.Width(300), s.Padding(14), s.Gap(10), s.Radius(12),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Start)).Children(func() {
			modMark(app, i18n.T("mods.flow.name"), "", "brand-github")
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
				titleText(app, i18n.T("mods.flow.name"))
				if installed {
					subtleText(app, i18n.T("mods.installed"))
				} else {
					subtleText(app, i18n.T("mods.market.byRove"))
				}
			})
		})
		noteText(app, i18n.T("mods.flow.try"))
		ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			button(app, "mods-flow-preview", func() string { return i18n.T("mods.preview") }, kit.Neutral, nil, func() {
				m.showFeature("flow")
			})
		})
	})
}

func flowCard(app *state.App, m *Model, entry shared.MarketEntry, installed bool) {
	card(app, func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(18), s.Align(s.Start)).Children(func() {
			ui.Column().Style(s.Grow(1), s.MinWidth(240), s.Gap(10)).Children(func() {
				ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Start)).Children(func() {
					modMark(app, i18n.T("mods.flow.name"), "", "brand-github")
					ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
						titleText(app, i18n.T("mods.flow.name"))
						subtleText(app, i18n.T("mods.flow.meta"))
					})
				})
				bodyText(app, i18n.T("mods.flow.line"))
				noteText(app, i18n.T("mods.flow.desc"))
				ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
					if installed {
						statePill(app, i18n.T("mods.installed"), "success")
					} else {
						ref := entry.Ref
						button(app, "mods-flow-review", func() string { return i18n.T("mods.market.review") }, kit.Primary, nil, func() {
							m.openInstall(ref)
						})
					}
					if href := shared.ManifestURL(entry.Ref); href != "" {
						openURLButton(app, "mods-flow-manifest", func() string { return i18n.T("mods.manifest") }, href)
					}
				})
				noteText(app, i18n.T("mods.needsGithub"))
			})
			ui.Column().Style(s.Grow(1), s.MinWidth(280)).Children(func() {
				exampleBoard(app, m, "flow", i18n.T("mods.flow.name"))
			})
		})
	})
}

func kanbanFeatureCard(app *state.App, m *Model, reg *feature.Registry, row shared.Builtin, busy bool) {
	card(app, func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(18), s.Align(s.Start)).Children(func() {
			ui.Column().Style(s.Grow(1), s.MinWidth(240), s.Gap(10)).Children(func() {
				ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Start)).Children(func() {
					modMark(app, row.Name, "", builtinGlyph(row.ID))
					ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
						titleText(app, row.Name)
						subtleText(app, i18n.T("mods.builtin"))
					})
				})
				bodyText(app, i18n.T("mods.kanban.line"))
				noteText(app, i18n.T("mods.kanban.desc"))
				ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
					disabled := func() bool { return busy }
					if row.Installed {
						if _, ok := reg.Page("kanban"); ok {
							button(app, "mods-kanban-open", func() string { return i18n.T("mods.open") }, kit.Primary, nil, func() {
								app.Page.Set("kanban")
							})
						}
						button(app, "mods-kanban-off", func() string { return i18n.T("mods.turnOff") }, kit.Neutral, disabled, func() {
							m.setBuiltin(row, false)
						})
					} else {
						button(app, "mods-kanban-enable", func() string { return i18n.T("mods.enable") }, kit.Primary, disabled, func() {
							m.setBuiltin(row, true)
						})
					}
				})
			})
			ui.Column().Style(s.Grow(1), s.MinWidth(280)).Children(func() {
				exampleBoard(app, m, "kanban", row.Name)
			})
		})
	})
}

func marketBuiltinCard(app *state.App, m *Model, row shared.Builtin, busy bool) {
	desc := row.Description
	if row.ID == "kanban" {
		desc = i18n.T("mods.kanban.line")
	}
	ui.Column().Style(
		s.Width(300), s.Padding(14), s.Gap(10), s.Radius(12),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Key("mods-market-builtin:" + row.ID).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Start)).Children(func() {
			modMark(app, row.Name, "", builtinGlyph(row.ID))
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
				nameText(app, row.Name)
				subtleText(app, i18n.T("mods.builtin"))
			})
		})
		noteText(app, desc)
		if row.ID == "kanban" {
			button(app, "mods-kanban-preview", func() string { return i18n.T("mods.preview") }, kit.Neutral, nil, func() {
				m.showFeature("kanban")
			})
			return
		}
		ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			pillText := i18n.T("mods.off")
			tone := "muted"
			if row.Installed {
				pillText = i18n.T("mods.on")
				tone = "success"
			}
			statePill(app, pillText, tone)
			disabled := func() bool { return busy }
			if row.Installed {
				button(app, "mods-market-builtin-toggle:"+row.ID, func() string { return i18n.T("mods.turnOff") }, kit.Neutral, disabled, func() {
					m.setBuiltin(row, false)
				})
			} else {
				button(app, "mods-market-builtin-toggle:"+row.ID, func() string { return i18n.T("mods.enable") }, kit.Primary, disabled, func() {
					m.setBuiltin(row, true)
				})
			}
		})
	})
}

func marketEntryCard(app *state.App, m *Model, entry shared.MarketEntry, busy bool) {
	name := shared.MarketName(entry.Ref)
	owner := ""
	if i := strings.Index(entry.Ref, "/"); i > 0 {
		owner = entry.Ref[:i]
	}
	meta := i18n.T("mods.market.byRove")
	if !entry.FirstParty {
		parts := make([]string, 0, 2)
		if owner != "" {
			parts = append(parts, owner)
		}
		if entry.Stars != nil {
			parts = append(parts, tf("mods.market.stars", "stars", strconv.Itoa(*entry.Stars)))
		}
		meta = strings.Join(parts, " · ")
	}
	ui.Column().Style(
		s.Width(300), s.Padding(14), s.Gap(10), s.Radius(12),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Key("mods-market:" + entry.Ref).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Start)).Children(func() {
			modMark(app, name, "", "")
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
				nameText(app, name)
				subtleText(app, meta)
			})
		})
		noteText(app, entry.Desc)
		ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			if entry.Installed {
				statePill(app, i18n.T("mods.installed"), "success")
			} else {
				ref := entry.Ref
				disabled := func() bool { return busy }
				button(app, "mods-market-review:"+ref, func() string { return i18n.T("mods.market.review") }, kit.Primary, disabled, func() {
					m.openInstall(ref)
				})
			}
			if href := shared.ManifestURL(entry.Ref); href != "" {
				kit.Link(app, "mods-market-manifest:"+entry.Ref, func() string { return i18n.T("mods.manifest") }, func() {
					if c := ui.Current(); c != nil {
						c.OpenURL(href)
					}
				})
			}
		})
	})
}

func makeCard(app *state.App) {
	ui.Column().Style(
		s.Width(300), s.Padding(14), s.Gap(10), s.Radius(12),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Key("mods-make").Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Start)).Children(func() {
			modMark(app, i18n.T("mods.makeName"), "", "terminal")
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
				nameText(app, i18n.T("mods.makeName"))
				subtleText(app, i18n.T("mods.makeMeta"))
			})
		})
		noteText(app, i18n.T("mods.makeDesc"))
		ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			button(app, "mods-make-go", func() string { return i18n.T("mods.makeGo") }, kit.Neutral, nil, func() {
				feature.OpenNewSession(app, state.NewSessionSeed{Prompt: i18n.Peek("mods.makePrompt"), Ungrouped: true})
			})
		})
	})
}
