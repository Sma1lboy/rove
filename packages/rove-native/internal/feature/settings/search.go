package settings

import (
	"strings"
	"time"

	"github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type searchRow struct {
	id       string
	labelKey string
	label    func() string
	hintKey  string
	hint     func() string
	keywords string
	groupKey string
}

type sectionDef struct {
	id          string
	icon        string
	view        func(app *state.App, m *model)
	search      func() []searchRow
	searchModel func(m *model) []searchRow
}

type groupDef struct {
	id       string
	labelKey string
	sections []string
}

var registered = map[string]*sectionDef{}

func registerSection(def sectionDef) {
	registered[def.id] = &def
}

var sectionGroups = []groupDef{
	{id: "preferences", labelKey: "settings.groupPrefs", sections: []string{"general", "appearance", "browser", "notifications", "keys"}},
	{id: "agents", labelKey: "settings.groupAgents", sections: []string{"engines", "voice"}},
	{id: "more", labelKey: "settings.groupMore", sections: []string{"about", "feedback", "dev"}},
}

func firstSection() string {
	for _, g := range sectionGroups {
		for _, id := range g.sections {
			if registered[id] != nil {
				return id
			}
		}
	}
	return "general"
}

type searchHit struct {
	id        string
	section   string
	labelKey  string
	labelText string
	hintKey   string
	hintText  string
	hasHint   bool
	groupKey  string
}

func (m *model) searchHits() []searchHit {
	q := strings.ToLower(strings.TrimSpace(m.query.Get()))
	if q == "" {
		return nil
	}
	var out []searchHit
	for _, g := range sectionGroups {
		for _, id := range g.sections {
			def := registered[id]
			if def == nil || (def.search == nil && def.searchModel == nil) {
				continue
			}
			secLabel := strings.ToLower(i18n.T("settings.section." + id))
			secDesc := strings.ToLower(i18n.T("settings.desc." + id))
			var rows []searchRow
			if def.search != nil {
				rows = append(rows, def.search()...)
			}
			if def.searchModel != nil {
				rows = append(rows, def.searchModel(m)...)
			}
			for _, row := range rows {
				label := ""
				if row.label != nil {
					label = row.label()
				} else {
					label = i18n.T(row.labelKey)
				}
				hint := ""
				if row.hint != nil {
					hint = row.hint()
				} else if row.hintKey != "" {
					hint = i18n.T(row.hintKey)
				}
				hay := strings.ToLower(label + " " + hint + " " + row.keywords + " " + secLabel + " " + secDesc)
				if !strings.Contains(hay, q) {
					continue
				}
				out = append(out, searchHit{
					id:        row.id,
					section:   id,
					labelKey:  row.labelKey,
					labelText: label,
					hintKey:   row.hintKey,
					hintText:  hint,
					hasHint:   hint != "",
					groupKey:  row.groupKey,
				})
			}
		}
	}
	return out
}

func (m *model) jump(section, id string) {
	m.query.Set("")
	m.section.Set(section)
	m.highlight.Set(id)
	scrolled := false
	ui.AfterFrame(func() {
		if el := m.rowRefs[id]; el != nil && !scrolled {
			scrolled = true
			el.ScrollIntoView(ui.ScrollIntoViewOptions{Align: style.Center})
		}
	})
	if m.ctx != nil {
		m.ctx.After(300*time.Millisecond, func() {
			if el := m.rowRefs[id]; el != nil && m.highlight.Peek() == id {
				el.ScrollIntoView(ui.ScrollIntoViewOptions{Align: style.Center})
			}
		})
		m.ctx.After(1800*time.Millisecond, func() {
			if m.highlight.Peek() == id {
				m.highlight.Set("")
			}
		})
	}
}
