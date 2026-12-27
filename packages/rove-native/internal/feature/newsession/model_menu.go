package newsession

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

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
		menuBack(app, "newsession-model-back", func() string { return i18n.T("newsession.model") }, up)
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
							cursorRow(row, cursor, idx, at)
						}
						if extra {
							idx := len(filtered)
							text := strings.Replace(i18n.T("newsession.useModel"), "%s", typed, 1)
							row := menuRow(app, "newsession-model-use:"+typed, nil, text, "", nil, func() { pick(typed) })
							cursorRow(row, cursor, idx, at)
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
		menuBack(app, "newsession-effort-back", func() string { return i18n.T("newsession.effort") }, up)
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
