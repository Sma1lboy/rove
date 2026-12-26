package newsession

import (
	"fmt"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func engineMenuContext(ns *session) (rows []engineRow, missing map[string]bool, engineID string, remote bool, shellOn bool, compareOn bool, pickIDs []string) {
	rows, missing, engineID, remote = ns.shownEnginesState()
	if !remote {
		rows = append(slicesClone(rows), engineRow{ID: shellEngine, Name: i18n.T("newsession.shell")})
	}
	shellOn = !remote && ns.shellOn.Get()
	compareAvailable := ns.compareAvailable()
	compareOn = ns.compareOn.Get() && compareAvailable && !shellOn
	if compareOn {
		pickIDs = slicesClone(ns.compareIDs.Get())
		if len(pickIDs) == 0 && engineID != "" {
			pickIDs = []string{engineID}
		}
	} else if engineID != "" {
		pickIDs = []string{engineID}
	}
	return
}

func (s *session) compareAvailable() bool {
	if s.machine.Get() != "" || s.ungrouped.Get() || s.shellOn.Get() {
		return false
	}
	repos := s.repoPicked.Get()
	clones := s.toClones.Get()
	probes := s.probes.Get()
	plain := false
	for _, path := range repos {
		if probe, ok := probes[path]; ok && plainGit(probe) {
			plain = true
		}
	}
	return !startsInPlace(s.worktree.Get(), plain, len(repos)+len(clones))
}

func engineMark(app *state.App, e *engineRow) ui.Element {
	if e != nil && e.Img != nil {
		src := e.Img
		return ui.Image(func() ui.ImageSource { return src }).Fit(ui.Contain).Style(
			s.Width(16), s.Height(16), s.NoShrink(true),
		)
	}
	if e != nil && e.SVG != nil {
		return ui.Image(e.SVG).Fit(ui.Contain).Style(
			s.Width(16), s.Height(16), s.NoShrink(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	}
	name := ""
	if e != nil {
		name = e.Name
		if name == "" {
			name = e.ID
		}
	}
	letter := "?"
	for _, r := range name {
		letter = strings.ToUpper(string(r))
		break
	}
	return ui.Box().Style(
		s.Width(16), s.Height(16), s.Radius(4), s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().Accent }),
		s.Align(s.Center), s.Justify(s.Center),
	).Children(func() {
		ui.Text(letter).Style(
			s.Font("monospace"), s.FontWeight(s.Bold), s.FontSize(func() float32 { return typeScale(app).Meta() * 0.72 }),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	})
}

func engineSetPinsLabel(engine *engineRow, set engineSet) string {
	parts := []string{}
	if set.Model != "" {
		parts = append(parts, modelLabel(engine, set.Model))
	}
	if set.Effort != "" {
		parts = append(parts, set.Effort)
	}
	if len(parts) == 0 {
		return i18n.T("newsession.default")
	}
	return strings.Join(parts, " · ")
}

func engineChip(app *state.App, ns *session) {
	open := ui.NewSignal(false)
	active := func() bool { return open.Get() }
	label := func() string {
		rows, _, engineID, _, shellOn, compareOn, pickIDs := engineMenuContext(ns)
		if shellOn {
			return i18n.T("newsession.shell")
		}
		if compareOn {
			names := make([]string, 0, len(pickIDs))
			for _, id := range pickIDs {
				name := id
				if e := findEngine(rows, id); e != nil && e.Name != "" {
					name = e.Name
				}
				names = append(names, name)
			}
			if len(names) > 0 {
				return engineChipLabel(names)
			}
		}
		engine := findEngine(rows, engineID)
		if engine == nil && engineID == "" {
			return i18n.T("newsession.choose")
		}
		set := ns.engineSetOf(engineID)
		name := setLabel(engine, engineSet{Engine: engineID, Model: set.Model}, engineID)
		if set.Effort != "" {
			name += " · " + set.Effort
		}
		return name
	}
	var anchor ui.Element
	anchor = chipButton(app, "newsession-engine-chip", label, func() string {
		return i18n.T("newsession.enginePickTitle") + ": " + label()
	}, active, func() { open.Set(!open.Peek()) }, func() {
		ui.Dynamic(func() {
			rows, _, engineID, _, shellOn, _, _ := engineMenuContext(ns)
			if !shellOn {
				if engine := findEngine(rows, engineID); engine != nil && engine.ID != shellEngine {
					engineMark(app, engine)
				}
			}
		})
		ui.Text(func() string { return label() }).Style(
			s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.MaxWidth(260),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if active() {
					return p.Ink
				}
				return p.Muted
			}),
		)
	})
	ui.PopoverBase(anchor, open, func(panel ui.Element) {
		panel.Style(popoverStyle(app, 344))
		engineMenu(app, ns, func() { open.Set(false) })
	}, ui.Placement{Side: ui.SideTop, Align: s.End, Offset: 8})
}

func (ns *session) pickEngineMenu(id string) {
	if id == shellEngine {
		ns.shellOn.Set(true)
		return
	}
	ns.shellOn.Set(false)
	ns.enginePicked.Set(id)
}

func (ns *session) toggleCompare(on bool) {
	if on {
		_, _, engineID, _, _, compareOn, _ := engineMenuContext(ns)
		if compareOn {
			return
		}
		var ids []string
		if engineID != "" {
			ids = []string{engineID}
		}
		ns.compareIDs.Set(ids)
		ns.compareOn.Set(true)
		return
	}
	ns.compareOn.Set(false)
}

func (ns *session) toggleCompareEngine(id string) {
	_, _, engineID, _, _, compareOn, pickIDs := engineMenuContext(ns)
	ids := pickIDs
	if !compareOn {
		ids = nil
		if engineID != "" {
			ids = []string{engineID}
		}
	}
	next := toggleEngine(ids, id)
	ns.compareIDs.Set(next)
	if len(next) > 0 && next[0] != engineID {
		ns.enginePicked.Set(next[0])
	}
}

func engineMenu(app *state.App, ns *session, close func()) {
	viewEngine := ui.NewSignal("")
	viewPart := ui.NewSignal("")
	modelQuery := ui.NewSignal("")
	typing := ui.NewSignal(false)

	up := func() {
		_, _, _, _, _, compareOn, _ := engineMenuContext(ns)
		if compareOn && viewPart.Peek() != "engine" {
			viewPart.Set("engine")
			return
		}
		viewEngine.Set("")
		viewPart.Set("")
		typing.Set(false)
	}

	ui.Show(func() bool { return viewEngine.Get() == "" }, func() {
		engineRootMenu(app, ns, close, func(id, part string) {
			viewEngine.Set(id)
			viewPart.Set(part)
			modelQuery.Set("")
			typing.Set(false)
		})
	}, func() {
		ui.Show(func() bool { return viewPart.Get() == "model" }, func() {
			modelMenu(app, ns, viewEngine.Peek(), modelQuery, typing, up)
		}, func() {
			ui.Show(func() bool { return viewPart.Get() == "effort" }, func() {
				effortMenu(app, ns, viewEngine.Peek(), up)
			}, func() {
				engineSettingsMenu(app, ns, viewEngine.Peek(), up, func(part string) {
					viewPart.Set(part)
					modelQuery.Set("")
					typing.Set(false)
				})
			})
		})
	})
}

func engineRootMenu(app *state.App, ns *session, close func(), openSettings func(id, part string)) {
	ui.Dynamic(func() {
		rows, missing, engineID, remote, shellOn, compareOn, pickIDs := engineMenuContext(ns)
		selected := engineID
		if shellOn {
			selected = shellEngine
		}
		ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(680)).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.Gap(1)).Children(func() {
				ui.Text(func() string { return i18n.T("newsession.engine") }).Style(
					s.Padding(8, 12, 4, 12), s.FontSize(typeScale(app).Meta), s.FontWeight(s.Medium),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				for _, row := range rows {
					e := row
					if e.ID == shellEngine {
						menuRule(app)
					}
					checked := func() bool {
						if compareOn {
							return slicesContains(pickIDs, e.ID)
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
					boxButton(item, func() {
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
							s.FontSize(typeScale(app).Body), s.FontWeight(s.Medium), s.Grow(1), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
							s.Opacity(func() float32 {
								if e.Ready != nil && !*e.Ready && !isMissing {
									return 0.65
								}
								return 1
							}),
						)
						if note != "" {
							ui.Text(note).Style(
								s.FontSize(typeScale(app).Meta), s.SingleLine(true),
								s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
							)
						}
						if checked() {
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
		back := ui.Row().Key("newsession-engine-back").Label(func() string { return e.Name }).KeepFocus()
		boxButton(back, up)
		back.Style(s.Width(s.Fill), s.Padding(6, 10), s.Radius(8), s.Gap(6), s.Align(s.Center),
			s.Cursor(s.CursorPointer), s.Hover(s.Background(s.Palette.SurfaceHover))).Children(func() {
			icon("chevron-left").Style(s.Width(14), s.Height(14),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
			ui.Text(e.Name).Style(
				s.FontSize(typeScale(app).Body), s.FontWeight(s.Medium),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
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

func modelMenu(app *state.App, ns *session, id string, query *ui.Signal[string], typing *ui.Signal[bool], up func()) {
	cursor := ui.NewSignal(0)
	ui.Watch(query.Get, func(_, _ string) { cursor.Set(0) })
	ui.Dynamic(func() {
		engineID := id
		rows, _, _, _, _, _, _ := engineMenuContext(ns)
		eng := findEngine(rows, engineID)
		if eng == nil {
			return
		}
		e := *eng
		models := make([]modelOption, 0, len(e.Models))
		for _, m := range e.Models {
			label := m.Label
			if label == "" {
				label = modelLabel(&e, m.ID)
			}
			models = append(models, modelOption{ID: m.ID, Label: label})
		}
		current := ns.engineSetOf(engineID).Model
		known := []modelOption{{ID: "", Label: i18n.T("newsession.default")}}
		hasCurrent := current == ""
		for _, m := range models {
			if m.ID == current {
				hasCurrent = true
			}
			dup := false
			for _, k := range known {
				if k.ID == m.ID {
					dup = true
					break
				}
			}
			if !dup && m.ID != "" {
				known = append(known, m)
			}
		}
		if !hasCurrent {
			known = append(known, modelOption{ID: current, Label: modelLabel(&e, current)})
		}
		back := ui.Row().Key("newsession-model-back").Label(func() string { return i18n.T("newsession.model") }).KeepFocus()
		boxButton(back, up)
		back.Style(s.Width(s.Fill), s.Padding(6, 10), s.Radius(8), s.Gap(6), s.Align(s.Center),
			s.Cursor(s.CursorPointer), s.Hover(s.Background(s.Palette.SurfaceHover))).Children(func() {
			icon("chevron-left").Style(s.Width(14), s.Height(14),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
			ui.Text(func() string { return i18n.T("newsession.model") }).Style(
				s.FontSize(typeScale(app).Body), s.FontWeight(s.Medium),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
		menuRule(app)
		pick := func(model string) {
			ns.updateEngineSet(engineID, func(set engineSet) engineSet {
				set.Model = model
				return set
			})
			up()
		}
		showSearch := func() bool { return typing.Get() || len(models) > 8 || len(models) == 0 }
		placeholder := func() string {
			if len(models) == 0 {
				return i18n.T("newsession.typeModel")
			}
			return i18n.T("newsession.searchModel")
		}
		ui.Show(showSearch, func() {
			var input *ui.TextInputElement
			input = textField(app, query, "newsession-model-search", placeholder, placeholder)
			input.OnTextKey(func(k ui.TextKey) bool {
				if input != nil && input.Composing() {
					return false
				}
				typed := strings.TrimSpace(query.Peek())
				filtered := filterModels(known, query.Peek())
				extra := typed != "" && !anyModelID(known, typed)
				count := len(filtered)
				if extra {
					count++
				}
				at := clampInt(cursor.Peek(), count)
				switch k.Key {
				case ui.KeyEscape:
					up()
					return true
				case ui.KeyDown:
					if count > 0 {
						cursor.Set((at + 1) % count)
					}
					return true
				case ui.KeyUp:
					if count > 0 {
						cursor.Set((at - 1 + count) % count)
					}
					return true
				case ui.KeyEnter:
					if k.Mods != 0 {
						return false
					}
					if at < len(filtered) {
						pick(filtered[at].ID)
						return true
					}
					if extra {
						pick(typed)
						return true
					}
				}
				return false
			})
			ui.Dynamic(func() {
				typed := strings.TrimSpace(query.Get())
				filtered := filterModels(known, query.Get())
				extra := typed != "" && !anyModelID(known, typed)
				count := len(filtered)
				if extra {
					count++
				}
				at := clampInt(cursor.Get(), count)
				ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(300)).Children(func() {
					ui.Column().Style(s.Width(s.Fill), s.Gap(1)).Children(func() {
						for i, m := range filtered {
							idx := i
							opt := m
							row := menuRow(app, "newsession-model-option:"+opt.ID, func() bool { return opt.ID == current },
								opt.Label, "", nil, func() { pick(opt.ID) })
							row.OnPointer(func(ev ui.PointerEvent) {
								if ev.Kind == ui.PointerMove {
									cursor.Set(idx)
								}
							})
							row.Style(s.Dynamic(func() s.Attr {
								if at == idx {
									return s.Background(s.Palette.SurfaceHover)
								}
								return s.Attr{}
							}))
						}
						if extra {
							idx := len(filtered)
							text := strings.Replace(i18n.T("newsession.useModel"), "%s", typed, 1)
							row := menuRow(app, "newsession-model-use:"+typed, nil, text, "", nil, func() { pick(typed) })
							row.OnPointer(func(ev ui.PointerEvent) {
								if ev.Kind == ui.PointerMove {
									cursor.Set(idx)
								}
							})
							row.Style(s.Dynamic(func() s.Attr {
								if at == idx {
									return s.Background(s.Palette.SurfaceHover)
								}
								return s.Attr{}
							}))
						}
					})
				})
			})
			ui.AfterFrame(func() {
				if input != nil && input.Valid() {
					input.Focus()
				}
			})
		}, func() {
			ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(300)).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.Gap(1)).Children(func() {
					for _, m := range known {
						opt := m
						menuRow(app, "newsession-model-option:"+opt.ID, func() bool { return opt.ID == current },
							opt.Label, "", nil, func() { pick(opt.ID) })
					}
					menuRule(app)
					menuRow(app, "newsession-model-type", nil, i18n.Peek("newsession.otherModel"), "", nil, func() {
						typing.Set(true)
						query.Set("")
					})
				})
			})
		})
	})
}

func filterModels(models []modelOption, query string) []modelOption {
	q := strings.ToLower(strings.TrimSpace(query))
	if q == "" {
		return models
	}
	var out []modelOption
	for _, m := range models {
		if strings.Contains(strings.ToLower(m.ID+"\n"+m.Label), q) {
			out = append(out, m)
		}
	}
	return out
}

func anyModelID(models []modelOption, id string) bool {
	for _, m := range models {
		if m.ID == id {
			return true
		}
	}
	return false
}

func effortMenu(app *state.App, ns *session, id string, up func()) {
	ui.Dynamic(func() {
		engineID := id
		rows, _, _, _, _, _, _ := engineMenuContext(ns)
		eng := findEngine(rows, engineID)
		if eng == nil {
			return
		}
		e := *eng
		current := ns.engineSetOf(engineID).Effort
		back := ui.Row().Key("newsession-effort-back").Label(func() string { return i18n.T("newsession.effort") }).KeepFocus()
		boxButton(back, up)
		back.Style(s.Width(s.Fill), s.Padding(6, 10), s.Radius(8), s.Gap(6), s.Align(s.Center),
			s.Cursor(s.CursorPointer), s.Hover(s.Background(s.Palette.SurfaceHover))).Children(func() {
			icon("chevron-left").Style(s.Width(14), s.Height(14),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
			ui.Text(func() string { return i18n.T("newsession.effort") }).Style(
				s.FontSize(typeScale(app).Body), s.FontWeight(s.Medium),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
		menuRule(app)
		options := append([]string{""}, e.EffortLevels...)
		for _, lv := range options {
			level := lv
			label := level
			if label == "" {
				label = i18n.T("newsession.default")
			}
			menuRow(app, "newsession-effort-option:"+level, func() bool { return level == current },
				label, "", nil, func() {
					ns.updateEngineSet(engineID, func(set engineSet) engineSet {
						set.Effort = level
						return set
					})
					up()
				})
		}
	})
}
