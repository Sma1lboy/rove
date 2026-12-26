package composer

import (
	"context"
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
		info.Name = e.Name
		info.Icon = e.iconSVG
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

func clampIndex(at, n int) int {
	if n == 0 {
		return 0
	}
	if at < 0 || at >= n {
		return 0
	}
	return at
}

type engineChoice struct {
	Kind  string
	ID    string
	Label string
}

func engineChoices(info sessionModelInfo) []engineChoice {
	var out []engineChoice
	if info.AcceptsModel {
		for _, m := range modelOptions(info) {
			out = append(out, engineChoice{Kind: "model", ID: m.ID, Label: m.Label})
		}
	}
	if len(info.EffortLevels) > 0 {
		for _, l := range effortOptions(info) {
			text := l
			if text == "" {
				text = i18n.Peek("composer.default")
			}
			out = append(out, engineChoice{Kind: "effort", ID: l, Label: text})
		}
	}
	return out
}

func engineSummary(app *state.App, taskID string, info sessionModelInfo) string {
	name := info.Name
	if name == "" {
		if t, ok := taskByID(app, taskID); ok && t.Engine != nil {
			name = t.Engine.Name
		}
	}
	if name == "" {
		name = info.Engine
	}
	parts := make([]string, 0, 3)
	if name != "" {
		parts = append(parts, name)
	}
	if info.Model != "" {
		parts = append(parts, formatModelLabel(info.Engine, info.Model, info.Models))
	}
	if info.Effort != "" {
		parts = append(parts, info.Effort)
	}
	return strings.Join(parts, " · ")
}

func engineChoiceKey(c engineChoice) string {
	if c.Kind == "effort" {
		return "composer-effort-option:" + c.ID
	}
	return "composer-model-option:" + c.ID
}

func currentChoice(c engineChoice, info sessionModelInfo) bool {
	if c.Kind == "effort" {
		return info.Effort == c.ID
	}
	return info.Model == c.ID
}

func initialChoiceIndex(choices []engineChoice, info sessionModelInfo) int {
	for i, c := range choices {
		if currentChoice(c, info) {
			return i
		}
	}
	return 0
}

func (sc *composerState) closeOtherMenus() {
	sc.engineOpen.Set(false)
	sc.contextOpen.Set(false)
	sc.modeOpen.Set(false)
}

func (sc *composerState) closeMenus() {
	if sc.open.Peek() {
		sc.dismissed = sc.token
		sc.open.Set(false)
	}
	sc.closeOtherMenus()
}

func (sc *composerState) anyMenuOpen() bool {
	return sc.engineOpen.Peek() || sc.contextOpen.Peek() || sc.modeOpen.Peek() || sc.open.Peek()
}

func engineChipFace(app *state.App, h feature.ComposerHandle, info, peek func() sessionModelInfo, active func() bool) {
	ui.Show(func() bool { return info().Icon != nil }, func() {
		ic := peek().Icon
		ui.Icon(ic).Style(
			s.Width(16), s.Height(16),
			s.TextColor(func() s.Color {
				if active() {
					return app.Palette.Get().Ink
				}
				return app.Palette.Get().Muted
			}),
		)
	}, func() {
		ui.Text(func() string { return engineSummary(app, h.TaskID(), info()) }).Style(
			s.FontSize(12), s.FontWeight(s.Medium), s.SingleLine(true),
			s.TextColor(func() s.Color {
				if active() {
					return app.Palette.Get().Ink
				}
				return app.Palette.Get().Muted
			}),
		)
	})
}

func engineChip(app *state.App, h feature.ComposerHandle) {
	sc := stateOf(app)
	sc.bind(h)
	ui.Show(func() bool {
		info := sc.modelSig.Get()
		return info.Loaded && (info.Engine != "" || info.Model != "")
	}, func() {
		info := func() sessionModelInfo { return sc.modelSig.Get() }
		peek := func() sessionModelInfo { return sc.modelSig.Peek() }
		active := func() bool { return sc.engineOpen.Get() }
		title := func() string {
			return i18n.T("composer.engineTitle") + ": " + engineSummary(app, h.TaskID(), info())
		}
		ui.Show(func() bool { return len(engineChoices(info())) > 0 }, func() {
			btn := ui.Button("").Key("composer-engine").
				Label(title).
				Tooltip(title).
				Disabled(func() bool { return sc.modelBusy.Get() }).
				KeepFocus().
				OnClick(func() {
					if sc.engineOpen.Peek() {
						sc.engineOpen.Set(false)
						return
					}
					sc.closeMenus()
					choices := engineChoices(sc.modelSig.Peek())
					sc.engineCursor.Set(initialChoiceIndex(choices, sc.modelSig.Peek()))
					sc.engineOpen.Set(true)
				}).
				Style(chipStyle(app, active)).Children(func() {
				engineChipFace(app, h, info, peek, active)
			})
			ui.PopoverBase(btn, sc.engineOpen, func(panel ui.Element) {
				popoverPanel(app, panel)
				ui.Text(func() string { return i18n.T("composer.engineTitle") }).Style(popoverHeadingStyle(app))
				ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(360)).Children(func() {
					ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
						choices := engineChoices(sc.modelSig.Peek())
						lastKind := ""
						for i, c := range choices {
							ch, idx := c, i
							if ch.Kind != lastKind {
								heading := i18n.Peek("composer.model")
								if ch.Kind == "effort" {
									heading = i18n.Peek("composer.effort")
								}
								ui.Text(heading).Style(popoverHeadingStyle(app))
								lastKind = ch.Kind
							}
							menuRow(app,
								func() bool { return currentChoice(ch, info()) },
								func() bool { return sc.engineCursor.Get() == idx },
								ch.Label, engineChoiceKey(ch),
								func() {
									sc.engineOpen.Set(false)
									sc.pickEngine(h, ch)
								},
								func() { sc.engineCursor.Set(idx) },
							)
						}
					})
				})
			}, ui.Placement{Side: ui.SideTop, Align: s.End, Offset: 6})
		}, func() {
			ui.Box().Style(chipStyle(app, active)).Role(ui.RoleStatus).Label(title).Children(func() {
				engineChipFace(app, h, info, peek, active)
			})
		})
	}, func() {})
}

func (sc *composerState) pickEngine(h feature.ComposerHandle, c engineChoice) {
	switch c.Kind {
	case "model":
		sc.setModel(h, c.ID)
	case "effort":
		sc.setEffort(h, c.ID)
	}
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
	if sc.modeOpen.Peek() {
		options := sc.modeOptions()
		switch k.Key {
		case ui.KeyEscape:
			sc.modeOpen.Set(false)
			return true
		case ui.KeyDown, ui.KeyUp:
			if len(options) == 0 {
				return false
			}
			step := 1
			if k.Key == ui.KeyUp {
				step = -1
			}
			sc.modeCursor.Set((clampIndex(sc.modeCursor.Peek(), len(options)) + step + len(options)) % len(options))
			return true
		case ui.KeyEnter:
			if k.Mods != 0 {
				return false
			}
			at := clampIndex(sc.modeCursor.Peek(), len(options))
			sc.modeOpen.Set(false)
			if len(options) > 0 {
				sc.pickMode(h, options[at])
			}
			return true
		}
		return false
	}
	if sc.contextOpen.Peek() {
		if k.Key == ui.KeyEscape {
			sc.contextOpen.Set(false)
			return true
		}
		return false
	}
	if sc.engineOpen.Peek() {
		options := engineChoices(sc.modelSig.Peek())
		switch k.Key {
		case ui.KeyEscape:
			sc.engineOpen.Set(false)
			return true
		case ui.KeyDown, ui.KeyUp:
			if len(options) == 0 {
				return false
			}
			step := 1
			if k.Key == ui.KeyUp {
				step = -1
			}
			sc.engineCursor.Set((clampIndex(sc.engineCursor.Peek(), len(options)) + step + len(options)) % len(options))
			return true
		case ui.KeyEnter:
			if k.Mods != 0 {
				return false
			}
			at := clampIndex(sc.engineCursor.Peek(), len(options))
			sc.engineOpen.Set(false)
			if len(options) > 0 {
				sc.pickEngine(h, options[at])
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
	pickInfo := sc.modelSig.Peek()
	if model != nil {
		pickInfo.Model = *model
	}
	if effort != nil {
		pickInfo.Effort = *effort
	}
	pick := engineSummary(sc.app, taskID, pickInfo)
	sc.switching = true
	sc.modelBusy.Set(true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var reply struct {
			Applied string `json:"applied"`
		}
		err := sc.do(ctx, "tab.setEngine", args, &reply)
		sc.dispatch(func() {
			sc.switching = false
			sc.modelBusy.Set(false)
			if err != nil {
				sc.toastError(i18n.T("composer.modelFailed") + ": " + requestError(err))
			} else {
				key := "composer.engineNow"
				if reply.Applied == "after-turn" {
					key = "composer.engineQueued"
				} else if reply.Applied == "next-start" {
					key = "composer.engineNext"
				}
				sc.toast(strings.ReplaceAll(i18n.T(key), "{pick}", pick))
			}
			if sc.app.Selected.Peek() == taskID {
				sc.fetchModel(taskID)
			}
		})
	}()
}
