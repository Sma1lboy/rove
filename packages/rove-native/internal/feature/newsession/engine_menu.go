package newsession

import (
	"fmt"
	"rove-native/internal/feature/composer"
	"rove-native/internal/kit"
	"slices"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func engineMenu(app *state.App, ns *session, close func()) {
	viewEngine := ui.NewSignal("")
	viewPart := ui.NewSignal("")

	up := func() {
		_, _, _, _, _, compareOn, _ := engineMenuContext(ns)
		if compareOn && viewPart.Peek() != "engine" {
			viewPart.Set("engine")
			return
		}
		viewEngine.Set("")
		viewPart.Set("")
	}

	ui.Show(func() bool { return viewEngine.Get() == "" }, func() {
		engineRootMenu(app, ns, close, func(id, part string) {
			viewEngine.Set(id)
			viewPart.Set(part)
		})
	}, func() {
		ui.Show(func() bool { return viewPart.Get() == "model" }, func() {
			engineList(app, ns, viewEngine.Peek(), "model", up)
		}, func() {
			ui.Show(func() bool { return viewPart.Get() == "effort" }, func() {
				engineList(app, ns, viewEngine.Peek(), "effort", up)
			}, func() {
				engineSettingsMenu(app, ns, viewEngine.Peek(), up, func(part string) {
					viewPart.Set(part)
				})
			})
		})
	})
}

// engineList is kit's model or effort list on one engine's remembered set.
func engineList(app *state.App, ns *session, id, view string, back func()) {
	kit.EngineList(app, kit.EngineMenuProps{
		Key: "newsession",
		Engines: func() []kit.EngineOption {
			rows, _, _, _, _, _, _ := engineMenuContext(ns)
			e := findEngine(rows, id)
			if e == nil {
				return nil
			}
			return []kit.EngineOption{{ID: e.ID, Name: e.Name, Models: e.Models, Efforts: e.EffortLevels}}
		},
		Value: func() kit.EnginePick {
			set := ns.engineSetOf(id)
			return kit.EnginePick{Engine: id, Model: set.Model, Effort: set.Effort}
		},
		OnPick: func(pick kit.EnginePick) {
			ns.updateEngineSet(id, func(set engineSet) engineSet {
				set.Model, set.Effort = pick.Model, pick.Effort
				return set
			})
		},
	}, view, back)
}

func engineRootMenu(app *state.App, ns *session, close func(), openSettings func(id, part string)) {
	ui.Dynamic(func() {
		rows, missing, engineID, remote, shellOn, compareOn, pickIDs := engineMenuContext(ns)
		selected := engineID
		if shellOn {
			selected = shellEngine
		}
		ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(680)).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
				ui.Text(func() string { return i18n.T("newsession.engine") }).Style(
					s.Padding(8, 12, 3, 12), s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				for _, row := range rows {
					e := row
					if e.ID == shellEngine {
						menuRule(app).Style(s.Margin(2, 8))
					}
					checked := func() bool {
						if compareOn {
							return slices.Contains(pickIDs, e.ID)
						}
						return e.ID == selected
					}
					isMissing := missing != nil && missing[e.ID]
					isShell := e.ID == shellEngine
					note := ""
					if isMissing {
						note = i18n.T("newsession.missing")
					} else if !isShell && !remote && (e.Installed == nil || *e.Installed) && e.Ready != nil && !*e.Ready {
						note = i18n.T("newsession.engineSignIn")
					} else if !isShell && remote && e.Ready != nil && !*e.Ready {
						note = i18n.T("newsession.engineSignIn")
					}
					hovered := ui.NewSignal(false)
					item := ui.Row().Key("newsession-engine-option:" + e.ID).
						Label(func() string {
							if note != "" {
								return e.Name + " · " + note
							}
							return e.Name
						}).KeepFocus().OnHover(hovered.Set)
					if isMissing {
						item.Disabled(true)
					}
					composer.BoxButton(item, func() {
						if isMissing {
							return
						}
						if compareOn {
							ns.toggleCompareEngine(e.ID)
							return
						}
						if e.ID == selected {
							close()
							return
						}
						ns.pickEngineMenu(e.ID)
					})
					item.Style(
						s.MinHeight(32), s.Width(s.Fill), s.Padding(0, 12), s.Gap(8), s.Align(s.Center),
						s.Radius(8), s.Cursor(s.CursorPointer),
						s.Background(func() s.Color {
							p := app.Palette.Get()
							if checked() && !compareOn {
								return p.Menu
							}
							if hovered.Get() {
								return p.Hover
							}
							return s.Transparent
						}),
						s.Disabled(s.Opacity(0.45), s.Cursor(s.CursorDefault)),
					).Children(func() {
						if !isShell {
							engineMark(app, &e)
						}
						ui.Text(e.Name).Style(
							s.FontSize(kit.Type(app).Body), s.FontWeight(s.Medium), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
							s.Opacity(func() float32 {
								if e.Ready != nil && !*e.Ready && !isMissing {
									return 0.65
								}
								return 1
							}),
						)
						// rove-web puts auto margins on the note and the check: the note sits
						// midway on a checked row and at the end otherwise.
						ui.Box().Style(s.Grow(1))
						if note != "" {
							ui.Text(note).Style(
								s.FontSize(kit.Type(app).Meta), s.SingleLine(true),
								s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
							)
						}
						if checked() {
							if note != "" {
								ui.Box().Style(s.Grow(1))
							}
							icon("check").Style(
								s.Width(14), s.Height(14), s.NoShrink(true),
								s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
							)
						}
					})
				}
				hasSettings := false
				if compareOn {
					for _, id := range pickIDs {
						if e := findEngine(rows, id); e != nil && !isBareEngine(e) {
							if e.AcceptsModel != nil && !*e.AcceptsModel && len(e.EffortLevels) == 0 {
								continue
							}
							hasSettings = true
						}
					}
				} else if e := findEngine(rows, selected); e != nil && !isBareEngine(e) {
					if (e.AcceptsModel == nil || *e.AcceptsModel) || len(e.EffortLevels) > 0 {
						hasSettings = true
					}
				}
				if hasSettings {
					menuRule(app)
					if compareOn {
						for _, id := range pickIDs {
							eng := findEngine(rows, id)
							if eng == nil || isBareEngine(eng) {
								continue
							}
							engCopy := *eng
							e := &engCopy
							summary := engineSetPinsLabel(e, ns.engineSetOf(id))
							menuRow(app, "newsession-engine-compare-settings:"+id, nil, e.Name, summary, nil, func() {
								openSettings(id, "engine")
							})
						}
					} else if eng := findEngine(rows, selected); eng != nil && !isBareEngine(eng) {
						set := ns.engineSetOf(selected)
						if eng.AcceptsModel == nil || *eng.AcceptsModel {
							value := i18n.T("newsession.default")
							if set.Model != "" {
								value = modelLabel(eng, set.Model)
							}
							menuRow(app, "newsession-engine-model-row", nil, i18n.T("newsession.model"),
								value, nil, func() {
									openSettings(selected, "model")
								})
						}
						if len(eng.EffortLevels) > 0 {
							effort := set.Effort
							if effort == "" {
								effort = i18n.T("newsession.default")
							}
							menuRow(app, "newsession-engine-effort-row", nil, i18n.T("newsession.effort"),
								effort, nil, func() {
									openSettings(selected, "effort")
								})
						}
					}
				}
				compareAvailable := ns.compareAvailable() && !shellOn
				if compareAvailable && len(rows) > 1 {
					menuRule(app)
					label := i18n.T("newsession.compareEngines")
					if compareOn {
						label = i18n.T("newsession.oneEngine")
					}
					detail := ""
					if compareOn && len(pickIDs) > 1 {
						detail = fmt.Sprintf(i18n.T("newsession.startsCount"), len(pickIDs))
					}
					valueRow(app, "newsession-engine-compare", label, detail, func() { ns.toggleCompare(!compareOn) })
				}
			})
		})
	})
}

func isBareEngine(e *engineRow) bool {
	return e == nil || e.ID == shellEngine
}

func engineSettingsMenu(app *state.App, ns *session, id string, up func(), openPart func(part string)) {
	ui.Dynamic(func() {
		rows, _, _, _, _, _, _ := engineMenuContext(ns)
		eng := findEngine(rows, id)
		if eng == nil {
			return
		}
		e := *eng
		set := ns.engineSetOf(id)
		menuBack(app, "newsession-engine-back", func() string { return e.Name }, up)
		menuRule(app)
		if e.AcceptsModel == nil || *e.AcceptsModel {
			value := i18n.T("newsession.default")
			if set.Model != "" {
				value = modelLabel(&e, set.Model)
			}
			menuRow(app, "newsession-engine-model-row", nil, i18n.T("newsession.model"), value, nil, func() {
				openPart("model")
			})
		}
		if len(e.EffortLevels) > 0 {
			value := set.Effort
			if value == "" {
				value = i18n.T("newsession.default")
			}
			menuRow(app, "newsession-engine-effort-row", nil, i18n.T("newsession.effort"), value, nil, func() {
				openPart("effort")
			})
		}
	})
}
