package composer

import (
	"context"
	"encoding/json"
	"regexp"
	"slices"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

var claudeModelRe = regexp.MustCompile(`^(fable|opus|sonnet|haiku)(?:-(\d+)(?:-(\d+))?)?(?:-\d{8})?(\[[^\]]+\])?$`)

func formatModelLabel(engineID, id string, models []modelOption) string {
	raw := strings.TrimSpace(id)
	if raw == "" {
		return ""
	}
	for _, m := range models {
		if m.ID != raw || m.Label == "" {
			continue
		}
		return m.Label
	}
	norm := strings.ToLower(raw)
	if engineID == "" || engineID == "claude" {
		norm = strings.TrimPrefix(norm, "claude-")
		if match := claudeModelRe.FindStringSubmatch(norm); match != nil {
			family := strings.ToUpper(match[1][:1]) + match[1][1:]
			version := match[2]
			if match[3] != "" {
				version += "." + match[3]
			}
			out := family
			if version != "" {
				out += " " + version
			}
			if match[4] != "" {
				out += " " + match[4]
			}
			return out
		}
	}
	return raw
}

func (sc *composerState) engineFor(id string) *engineInfo {
	if id == "" {
		return nil
	}
	for i := range sc.engines {
		if sc.engines[i].ID == id {
			return &sc.engines[i]
		}
	}
	return nil
}

func (sc *composerState) buildModelInfo(taskID string) sessionModelInfo {
	raw, ok := sc.modelRaw[taskID]
	if !ok {
		return sessionModelInfo{}
	}
	info := sessionModelInfo{Loaded: true}
	if raw.Engine != nil {
		info.Engine = *raw.Engine
	}
	if info.Engine == "" {
		if t, ok := taskByID(sc.app, taskID); ok && t.Engine != nil {
			info.Engine = t.Engine.ID
		}
	}
	if raw.Model != nil {
		info.Model = *raw.Model
	}
	if raw.Effort != nil {
		info.Effort = *raw.Effort
	}
	if e := sc.engineFor(info.Engine); e != nil {
		info.Models = slices.Clone(e.Models)
		info.EffortLevels = slices.Clone(e.EffortLevels)
		info.Protocol = e.Protocol
		if e.AcceptsModel != nil {
			info.AcceptsModel = *e.AcceptsModel
		} else {
			info.AcceptsModel = true
		}
	} else {
		info.AcceptsModel = info.Model != "" || len(raw.Models) > 0 || raw.Pinned != nil
	}
	if len(raw.Models) > 0 {
		info.Models = slices.Clone(raw.Models)
	}
	if info.Model == "" && raw.Pinned != nil {
		info.Model = *raw.Pinned
	}
	return info
}

func modelLabel(info sessionModelInfo) string {
	if info.Model == "" {
		return i18n.T("composer.defaultModel")
	}
	return formatModelLabel(info.Engine, info.Model, info.Models)
}

func modelOptions(info sessionModelInfo) []modelOption {
	out := []modelOption{{ID: "", Label: i18n.Peek("composer.default")}}
	seen := map[string]bool{"": true}
	for _, m := range info.Models {
		if m.ID == "" || seen[m.ID] {
			continue
		}
		if m.Label == "" {
			m.Label = formatModelLabel(info.Engine, m.ID, nil)
		}
		seen[m.ID] = true
		out = append(out, m)
	}
	if info.Model != "" && !seen[info.Model] {
		out = append(out, modelOption{ID: info.Model, Label: formatModelLabel(info.Engine, info.Model, info.Models)})
	}
	return out
}

func effortOptions(info sessionModelInfo) []string {
	return append([]string{""}, info.EffortLevels...)
}

func indexModel(options []modelOption, id string) int {
	for i, o := range options {
		if o.ID == id {
			return i
		}
	}
	return 0
}

func indexEffort(options []string, effort string) int {
	for i, e := range options {
		if e == effort {
			return i
		}
	}
	return 0
}

func clampIndex(at, n int) int {
	if n == 0 {
		return 0
	}
	if at < 0 || at >= n {
		return 0
	}
	return at
}

func modelChip(app *state.App, h feature.ComposerHandle) {
	sc := stateOf(app)
	sc.bind(h)
	ui.Show(func() bool {
		info := sc.modelSig.Get()
		return info.Loaded && info.AcceptsModel && (info.Engine != "" || info.Model != "")
	}, func() {
		info := func() sessionModelInfo { return sc.modelSig.Get() }
		active := func() bool { return sc.modelOpen.Get() }
		label := func() string { return modelLabel(info()) }
		btn := ui.Button("").Key("composer-model").
			Label(func() string { return i18n.T("composer.model") + ": " + label() }).
			Tooltip(func() string { return i18n.T("composer.model") + ": " + label() }).
			Disabled(func() bool { return sc.modelBusy.Get() }).
			KeepFocus().
			OnClick(func() {
				if sc.modelOpen.Peek() {
					sc.modelOpen.Set(false)
					return
				}
				if sc.open.Peek() {
					sc.dismissed = sc.token
					sc.open.Set(false)
				}
				sc.effortOpen.Set(false)
				sc.modelCursor.Set(indexModel(modelOptions(sc.modelSig.Peek()), sc.modelSig.Peek().Model))
				sc.modelOpen.Set(true)
			}).
			Style(chipStyle(app, active)).Children(func() {
			ui.Text(label).Style(
				s.FontSize(12), s.FontWeight(s.Medium), s.SingleLine(true),
				s.TextColor(func() s.Color {
					if active() {
						return app.Palette.Get().Ink
					}
					return app.Palette.Get().Muted
				}),
			)
			icons.Icon("chevron-down").Style(
				s.Width(16), s.Height(16),
				s.TextColor(func() s.Color {
					if active() {
						return app.Palette.Get().Ink
					}
					return app.Palette.Get().Muted
				}),
			)
		})
		ui.PopoverBase(btn, sc.modelOpen, func(panel ui.Element) {
			popoverPanel(app, panel)
			ui.Text(func() string { return i18n.T("composer.model") }).Style(popoverHeadingStyle(app))
			ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(300)).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
					for i, opt := range modelOptions(sc.modelSig.Peek()) {
						o, idx := opt, i
						menuRow(app,
							func() bool { return info().Model == o.ID },
							func() bool { return sc.modelCursor.Get() == idx },
							o.Label, "composer-model-option:"+o.ID,
							func() {
								sc.modelOpen.Set(false)
								sc.setModel(h, o.ID)
							},
							func() { sc.modelCursor.Set(idx) },
						)
					}
				})
			})
		}, ui.Placement{Side: ui.SideTop, Align: s.Start, Offset: 6})
	}, func() {})
}

func effortChip(app *state.App, h feature.ComposerHandle) {
	sc := stateOf(app)
	sc.bind(h)
	ui.Show(func() bool {
		info := sc.modelSig.Get()
		return info.Loaded && len(info.EffortLevels) > 0
	}, func() {
		info := func() sessionModelInfo { return sc.modelSig.Get() }
		active := func() bool { return sc.effortOpen.Get() }
		label := func() string {
			if info().Effort != "" {
				return info().Effort
			}
			return i18n.T("composer.default")
		}
		btn := ui.Button("").Key("composer-effort").
			Label(func() string { return i18n.T("composer.effort") + ": " + label() }).
			Tooltip(func() string { return i18n.T("composer.effort") + ": " + label() }).
			Disabled(func() bool { return sc.modelBusy.Get() }).
			KeepFocus().
			OnClick(func() {
				if sc.effortOpen.Peek() {
					sc.effortOpen.Set(false)
					return
				}
				if sc.open.Peek() {
					sc.dismissed = sc.token
					sc.open.Set(false)
				}
				sc.modelOpen.Set(false)
				sc.effortCursor.Set(indexEffort(effortOptions(sc.modelSig.Peek()), sc.modelSig.Peek().Effort))
				sc.effortOpen.Set(true)
			}).
			Style(chipStyle(app, active)).Children(func() {
			ui.Text(label).Style(
				s.FontSize(12), s.FontWeight(s.Medium), s.SingleLine(true),
				s.TextColor(func() s.Color {
					if active() {
						return app.Palette.Get().Ink
					}
					return app.Palette.Get().Muted
				}),
			)
			icons.Icon("chevron-down").Style(
				s.Width(16), s.Height(16),
				s.TextColor(func() s.Color {
					if active() {
						return app.Palette.Get().Ink
					}
					return app.Palette.Get().Muted
				}),
			)
		})
		ui.PopoverBase(btn, sc.effortOpen, func(panel ui.Element) {
			popoverPanel(app, panel)
			ui.Text(func() string { return i18n.T("composer.effort") }).Style(popoverHeadingStyle(app))
			ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(300)).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
					for i, level := range effortOptions(sc.modelSig.Peek()) {
						lv, idx := level, i
						text := lv
						if text == "" {
							text = i18n.Peek("composer.default")
						}
						menuRow(app,
							func() bool { return info().Effort == lv },
							func() bool { return sc.effortCursor.Get() == idx },
							text, "composer-effort-option:"+lv,
							func() {
								sc.effortOpen.Set(false)
								sc.setEffort(h, lv)
							},
							func() { sc.effortCursor.Set(idx) },
						)
					}
				})
			})
		}, ui.Placement{Side: ui.SideTop, Align: s.End, Offset: 6})
	}, func() {})
}

func menuHook(app *state.App, h feature.ComposerHandle, k feature.ComposerKey) bool {
	if k.Key == 0 {
		return false
	}
	if h.Composing != nil && h.Composing() {
		return false
	}
	sc := stateOf(app)
	sc.handle = h
	if sc.modelOpen.Peek() {
		options := modelOptions(sc.modelSig.Peek())
		switch k.Key {
		case ui.KeyEscape:
			sc.modelOpen.Set(false)
			return true
		case ui.KeyDown, ui.KeyUp:
			if len(options) == 0 {
				return false
			}
			step := 1
			if k.Key == ui.KeyUp {
				step = -1
			}
			sc.modelCursor.Set((clampIndex(sc.modelCursor.Peek(), len(options)) + step + len(options)) % len(options))
			return true
		case ui.KeyEnter:
			if k.Mods != 0 {
				return false
			}
			at := clampIndex(sc.modelCursor.Peek(), len(options))
			sc.modelOpen.Set(false)
			if len(options) > 0 {
				sc.setModel(h, options[at].ID)
			}
			return true
		}
		return false
	}
	if sc.effortOpen.Peek() {
		options := effortOptions(sc.modelSig.Peek())
		switch k.Key {
		case ui.KeyEscape:
			sc.effortOpen.Set(false)
			return true
		case ui.KeyDown, ui.KeyUp:
			if len(options) == 0 {
				return false
			}
			step := 1
			if k.Key == ui.KeyUp {
				step = -1
			}
			sc.effortCursor.Set((clampIndex(sc.effortCursor.Peek(), len(options)) + step + len(options)) % len(options))
			return true
		case ui.KeyEnter:
			if k.Mods != 0 {
				return false
			}
			at := clampIndex(sc.effortCursor.Peek(), len(options))
			sc.effortOpen.Set(false)
			if len(options) > 0 {
				sc.setEffort(h, options[at])
			}
			return true
		}
		return false
	}
	return false
}

func popoverPanel(app *state.App, panel ui.Element) {
	panel.Style(
		s.MinWidth(240), s.MaxWidth(340), s.Padding(4), s.Gap(2), s.Radius(12),
		s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Shadow(s.BoxShadow{Y: 8, Blur: 28, Color: shadowColor(app)}),
	)
}

func popoverHeadingStyle(app *state.App) s.Attr {
	return s.Of(
		s.Padding(8, 12, 4, 12), s.FontSize(12), s.FontWeight(s.Medium),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func menuRow(app *state.App, selected, cursor func() bool, label, key string, onPick, onHover func()) {
	row := ui.Row().Key(key).Label(label).KeepFocus().OnPointer(func(ev ui.PointerEvent) {
		if ev.Kind == ui.PointerMove {
			onHover()
		}
	})
	boxButton(row, onPick).
		Style(
			s.Height(32), s.Width(s.Fill), s.Padding(0, 12), s.Gap(8), s.Align(s.Center),
			s.Radius(8), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				if selected() {
					return app.Palette.Get().Menu
				}
				if cursor() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			}),
		).Children(func() {
		ui.Text(label).Style(
			s.FontSize(13), s.FontWeight(s.Medium), s.Grow(1), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Show(selected, func() {
			icons.Icon("check").Style(
				s.Width(14), s.Height(14),
				s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
			)
		}, func() {})
	})
}

func (sc *composerState) setModel(h feature.ComposerHandle, model string) {
	sc.setPins(h, &model, nil)
}

func (sc *composerState) setEffort(h feature.ComposerHandle, effort string) {
	sc.setPins(h, nil, &effort)
}

func (sc *composerState) setPins(h feature.ComposerHandle, model, effort *string) {
	taskID := h.TaskID()
	if taskID == "" || sc.switching {
		return
	}
	args := map[string]any{"taskId": taskID, "tabId": tabID}
	if model != nil {
		args["model"] = *model
	}
	if effort != nil {
		args["effort"] = *effort
	}
	if turnRunning(sc.app) {
		args["when"] = "after-turn"
	} else {
		args["when"] = "now"
	}
	sc.switching = true
	sc.modelBusy.Set(true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var out json.RawMessage
		err := sc.do(ctx, "tab.setEngine", args, &out)
		sc.dispatch(func() {
			sc.switching = false
			sc.modelBusy.Set(false)
			if err != nil {
				sc.toast(i18n.T("composer.modelFailed") + ": " + requestError(err))
			}
			if sc.app.Selected.Peek() == taskID {
				sc.fetchModel(taskID)
			}
		})
	}()
}
