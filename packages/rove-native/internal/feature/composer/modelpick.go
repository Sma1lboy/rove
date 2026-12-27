package composer

import (
	"regexp"
	"slices"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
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
	raw, ok := sc.modelRaw[sc.key()]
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
		info.Icon = e.icon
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

func (sc *composerState) closeOtherMenus() {
	sc.closeChoice()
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

func engineChipFace(app *state.App, info func() sessionModelInfo) {
	ui.Dynamic(func() {
		ic := info().Icon
		if ic.img != nil {
			src := ic.img
			ui.Image(func() ui.ImageSource { return src }).Fit(ui.Contain).Style(
				s.Width(16), s.Height(16), s.NoShrink(true),
			)
			return
		}
		if ic.svg != nil {
			ui.Image(ic.svg).Fit(ui.Contain).Style(
				s.Width(16), s.Height(16), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			return
		}
		icons.Icon("settings").Style(s.Width(16), s.Height(16), s.NoShrink(true))
	})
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
		s.Padding(8, 12, 4, 12), s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium),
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
			s.FontSize(kit.Type(app).Body), s.FontWeight(s.Medium), s.Grow(1), s.SingleLine(true),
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
