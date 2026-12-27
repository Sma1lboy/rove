package kit

import (
	"regexp"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

const searchFromModels = 8

type EngineModel struct {
	ID    string `json:"id"`
	Label string `json:"label"`
}

type EngineOption struct {
	ID      string
	Name    string
	Icon    icons.EngineIcon
	Models  []EngineModel
	Efforts []string
	NoModel bool
}

// EnginePick is an engine with its model and effort; "" is the default of each.
type EnginePick struct{ Engine, Model, Effort string }

// EngineMenuProps describes an engine, model and effort menu. Key, Engines,
// Value and OnPick are required. Engines and Value are read reactively, so the
// menu must not sit in a Dynamic that rebuilds when they change.
type EngineMenuProps struct {
	Key     string
	Engines func() []EngineOption
	Value   func() EnginePick
	OnPick  func(EnginePick)
	// Default, when set, offers no engine at all under this name.
	Default string
	// Remembered is the model and effort an engine comes back with.
	Remembered func(engine string) (model, effort string)
}

var claudeModelID = regexp.MustCompile(`^(fable|opus|sonnet|haiku)(?:-(\d+)(?:-(\d+))?)?(?:-\d{8})?(\[[^\]]+\])?$`)

// ModelLabel is what a model ID is called: the engine's label, a Claude ID as
// "Opus 5.6", else the ID.
func ModelLabel(engine, id string, models []EngineModel) string {
	raw := strings.TrimSpace(id)
	if raw == "" {
		return ""
	}
	for _, m := range models {
		if m.ID == raw && m.Label != "" {
			return m.Label
		}
	}
	if engine != "" && engine != "claude" {
		return raw
	}
	match := claudeModelID.FindStringSubmatch(strings.TrimPrefix(strings.ToLower(raw), "claude-"))
	if match == nil {
		return raw
	}
	out := strings.ToUpper(match[1][:1]) + match[1][1:]
	if match[2] != "" {
		out += " " + match[2]
		if match[3] != "" {
			out += "." + match[3]
		}
	}
	if match[4] != "" {
		out += " " + match[4]
	}
	return out
}

func orDefault(v string) string {
	if v == "" {
		return i18n.T("kit.default")
	}
	return v
}

func fuzzyMatch(query, haystack string) bool {
	h := strings.ToLower(haystack)
	for _, word := range strings.Fields(strings.ToLower(query)) {
		w, at := []rune(word), 0
		for _, r := range h {
			if at < len(w) && r == w[at] {
				at++
			}
		}
		if at != len(w) {
			return false
		}
	}
	return true
}

type engineRow struct {
	key, label     string
	icon           *EngineOption
	selected, keep bool
	run            func()
}

type engineMenuState struct {
	p      EngineMenuProps
	view   *ui.Signal[string]
	query  *ui.Signal[string]
	typing *ui.Signal[bool]
	cursor *ui.Signal[int]
	// back, when set, is a menu that keeps its own first level.
	back func()
}

func (m *engineMenuState) engine(id string) (EngineOption, bool) {
	for _, e := range m.p.Engines() {
		if e.ID == id {
			return e, true
		}
	}
	return EngineOption{ID: id, Name: id}, false
}

func (m *engineMenuState) show(view string) {
	m.view.Set(view)
	m.query.Set("")
	m.typing.Set(false)
	m.cursor.Set(0)
}

func (m *engineMenuState) pick(next EnginePick) {
	m.p.OnPick(next)
	m.leave()
}

func (m *engineMenuState) leave() {
	if m.back != nil {
		m.back()
		return
	}
	m.show("")
}

func (m *engineMenuState) summary() string {
	v := m.p.Value()
	if v.Engine == "" && m.p.Default != "" {
		return m.p.Default
	}
	e, _ := m.engine(v.Engine)
	parts := []string{orDefault(e.Name)}
	if v.Model != "" {
		parts = append(parts, ModelLabel(v.Engine, v.Model, e.Models))
	}
	if v.Effort != "" {
		parts = append(parts, v.Effort)
	}
	return strings.Join(parts, " · ")
}

func (m *engineMenuState) searches(e EngineOption) bool {
	return m.typing.Get() || len(e.Models) > searchFromModels || len(e.Models) == 0
}

func (m *engineMenuState) rows() []engineRow {
	v := m.p.Value()
	e, _ := m.engine(v.Engine)
	var rows []engineRow
	switch m.view.Get() {
	case "engine":
		add := func(id, label string, icon *EngineOption) {
			rows = append(rows, engineRow{key: "-engine-option:" + id, label: label, icon: icon, selected: id == v.Engine, run: func() {
				if id == v.Engine {
					m.show("")
					return
				}
				next := EnginePick{Engine: id}
				if m.p.Remembered != nil && id != "" {
					next.Model, next.Effort = m.p.Remembered(id)
				}
				m.pick(next)
			}})
		}
		if m.p.Default != "" {
			add("", m.p.Default, nil)
		}
		for _, option := range m.p.Engines() {
			add(option.ID, option.Name, &option)
		}
	case "model":
		query := strings.TrimSpace(m.query.Get())
		exact := false
		add := func(id, label string) {
			exact = exact || id == query
			if query != "" && !fuzzyMatch(query, label+" "+id) {
				return
			}
			rows = append(rows, engineRow{key: "-model-option:" + id, label: label, selected: id == v.Model, run: func() {
				m.pick(EnginePick{v.Engine, id, v.Effort})
			}})
		}
		add("", i18n.T("kit.default"))
		known := v.Model == ""
		for _, model := range e.Models {
			if model.ID == "" {
				continue
			}
			known = known || model.ID == v.Model
			add(model.ID, ModelLabel(v.Engine, model.ID, e.Models))
		}
		if !known {
			add(v.Model, ModelLabel(v.Engine, v.Model, nil))
		}
		if query != "" && !exact {
			label := strings.ReplaceAll(i18n.T("kit.useModel"), "{model}", query)
			rows = append(rows, engineRow{key: "-model-typed", label: label, run: func() { m.pick(EnginePick{v.Engine, query, v.Effort}) }})
		}
		if !m.searches(e) {
			rows = append(rows, engineRow{key: "-model-type", label: i18n.T("kit.otherModel"), keep: true, run: func() {
				m.typing.Set(true)
				m.cursor.Set(0)
			}})
		}
	case "effort":
		for _, level := range append([]string{""}, e.Efforts...) {
			rows = append(rows, engineRow{key: "-effort-option:" + level, label: orDefault(level), selected: level == v.Effort, run: func() {
				m.pick(EnginePick{v.Engine, v.Model, level})
			}})
		}
	default:
		open := func(view, key, value string) {
			rows = append(rows, engineRow{key: "-pick-" + view, label: i18n.T(key) + " · " + value + "  ›", run: func() { m.show(view) }})
		}
		name := e.Name
		if v.Engine == "" {
			name = m.p.Default
		}
		open("engine", "kit.engine", orDefault(name))
		if v.Engine != "" {
			if !e.NoModel {
				open("model", "kit.model", orDefault(ModelLabel(v.Engine, v.Model, e.Models)))
			}
			if len(e.Efforts) > 0 {
				open("effort", "kit.effort", orDefault(v.Effort))
			}
		}
	}
	return rows
}

func newEngineMenu(p EngineMenuProps, view string) *engineMenuState {
	return &engineMenuState{p: p, view: ui.NewSignal(view), query: ui.NewSignal(""), typing: ui.NewSignal(false), cursor: ui.NewSignal(0)}
}

// EngineList draws the "model" or "effort" list of Value's engine, for a menu
// with a first level of its own. back leaves the list, also after a pick.
func EngineList(app *state.App, p EngineMenuProps, view string, back func()) {
	m := newEngineMenu(p, view)
	m.back = back
	m.body(app)
}

// EngineMenu is the composer's engine, model and effort menu: a chip that
// names the pick and opens the three lists. It returns the chip.
func EngineMenu(app *state.App, p EngineMenuProps) ui.Element {
	m := newEngineMenu(p, "")
	open := ui.NewSignal(false)
	sz := Type(app)
	ink := func() s.Color { return app.Palette.Get().Ink }
	toggle := func() {
		if !open.Peek() {
			m.show("")
		}
		open.Set(!open.Peek())
	}
	chip := ui.Box().Style(
		s.Height(32), s.Padding(0, 10), s.Radius(8), s.NoShrink(true), s.Direction(s.Horizontal),
		s.Gap(6), s.Align(s.Center), s.Cursor(s.CursorPointer),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).Key(p.Key).Role(ui.RoleButton).Label(m.summary).Focusable().OnClick(toggle).OnKey(enterRuns(toggle))
	chip.Children(func() {
		ui.DynamicOn(func() string { return p.Value().Engine }, func(id string) {
			var e EngineOption
			ok := ui.Untrack(func() (found bool) { e, found = m.engine(id); return })
			if ok {
				EngineMark(app, e.Icon, e.Name, e.ID, 16)
			}
		})
		ui.Text(m.summary).Style(s.FontSize(sz.Meta), s.SingleLine(true), s.MaxWidth(260), s.TextColor(ink))
		icons.Icon("chevron-down").Style(s.Width(12), s.Height(12), s.NoShrink(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
	})
	ui.PopoverBase(chip, open, func(panel ui.Element) { m.panel(app, panel) }, ui.Placement{Side: ui.SideBottom, Align: s.Start, Offset: 6})
	return chip
}

func enterRuns(run func()) func(ui.KeyEvent) bool {
	return func(ev ui.KeyEvent) bool {
		if ev.Mods != 0 || ev.Key != ui.KeyEnter && ev.Key != ui.KeySpace {
			return false
		}
		run()
		return true
	}
}

func (m *engineMenuState) panel(app *state.App, panel ui.Element) {
	sz := Type(app)
	panel.Style(
		s.MinWidth(240), s.MaxWidth(340), s.Padding(4), s.Gap(2), s.Radius(12),
		s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Shadow(s.BoxShadow{Y: 8, Blur: 28, Color: s.RGBA(0, 0, 0, 0.3)}),
	)
	ui.Text(func() string { return i18n.T("kit.engineTitle") }).Style(
		s.Padding(8, 12, 4, 12), s.FontSize(sz.Meta), s.FontWeight(s.Medium),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
	m.body(app)
}

func (m *engineMenuState) body(app *state.App) {
	searching := func() bool {
		e, _ := m.engine(m.p.Value().Engine)
		return m.view.Get() == "model" && m.searches(e)
	}
	ui.DynamicOn(m.view.Get, func(view string) {
		if view != "" {
			Link(app, m.p.Key+"-back", func() string { return i18n.T("kit.back") }, m.leave, Ink)
		}
	})
	ui.DynamicOn(searching, func(on bool) {
		if !on {
			return
		}
		input := ui.TextInput(m.query)
		input.OnTextKey(func(k ui.TextKey) bool {
			if input.Composing() {
				return false
			}
			if k.Key == ui.KeyEscape && m.back != nil {
				m.back()
				return true
			}
			rows := m.rows()
			n := len(rows)
			if n == 0 {
				return false
			}
			at := min(m.cursor.Peek(), n-1)
			switch k.Key {
			case ui.KeyDown:
				m.cursor.Set((at + 1) % n)
			case ui.KeyUp:
				m.cursor.Set((at - 1 + n) % n)
			case ui.KeyEnter:
				if k.Mods != 0 {
					return false
				}
				rows[at].run()
			default:
				return false
			}
			return true
		})
		input.OnChange(func() { m.cursor.Set(0) })
		input.Placeholder(func() string {
			if e, _ := m.engine(m.p.Value().Engine); len(e.Models) == 0 {
				return i18n.T("kit.typeModel")
			}
			return i18n.T("kit.searchModel")
		}).
			Style(s.Width(s.Fill), s.Height(30), s.Radius(8)).Key(m.p.Key + "-model-search").Focus()
	})
	ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(320)).Children(func() {
		ui.DynamicOn(func() string {
			v := m.p.Value()
			state := []string{m.view.Get(), v.Engine, v.Model, v.Effort, m.query.Get()}
			if searching() {
				state = append(state, "search")
			}
			for _, e := range m.p.Engines() {
				state = append(state, e.ID)
			}
			return strings.Join(state, "\x00")
		}, func(string) {
			ui.Column().Style(s.Width(s.Fill), s.Gap(2)).FocusGroup(ui.Vertical).Children(func() {
				rows, typed := m.rows(), searching()
				focus := 0
				for i, row := range rows {
					if row.selected {
						focus = i
					}
				}
				for i, row := range rows {
					el := m.row(app, row, func() bool { return typed && m.cursor.Get() == i })
					if !typed && i == focus {
						el.Focus()
					}
				}
			})
		})
	})
}

func (m *engineMenuState) row(app *state.App, r engineRow, cursor func() bool) ui.Element {
	hovered := ui.NewSignal(false)
	el := ui.Box().Key(m.p.Key + r.key).Label(r.label).Role(ui.RoleButton).Focusable().
		OnClick(r.run).OnKey(enterRuns(r.run)).OnHover(hovered.Set)
	el.Style(
		s.Direction(s.Horizontal), s.Height(32), s.Width(s.Fill), s.NoShrink(true), s.Padding(0, 12), s.Gap(8),
		s.Align(s.Center), s.Radius(8), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			switch {
			case r.selected:
				return app.Palette.Get().Menu
			case hovered.Get() || cursor() || el.Focused():
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).Children(func() {
		if r.icon != nil {
			EngineMark(app, r.icon.Icon, r.icon.Name, r.icon.ID, 16)
		}
		ui.Text(r.label).Style(
			s.FontSize(Type(app).Body), s.FontWeight(s.Medium), s.Grow(1), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		if r.selected {
			icons.Icon("check").Style(s.Width(14), s.Height(14), s.TextColor(func() s.Color { return app.Palette.Get().Accent }))
		}
	})
	return el
}
