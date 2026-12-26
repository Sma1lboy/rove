package settings

import (
	"strings"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type searchRow struct {
	id       string
	labelKey string
	hintKey  string
	hint     func() string
	keywords string
}

type sectionDef struct {
	id     string
	icon   string
	view   func(app *state.App, m *model)
	search func() []searchRow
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
	{id: "agents", labelKey: "settings.groupAgents", sections: []string{"engines", "voice", "connectors", "mods", "machines"}},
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
	id       string
	section  string
	labelKey string
	hintKey  string
	hintText string
	hasHint  bool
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
			if def == nil || def.search == nil {
				continue
			}
			secLabel := strings.ToLower(i18n.T("settings.section." + id))
			secDesc := strings.ToLower(i18n.T("settings.desc." + id))
			for _, row := range def.search() {
				label := i18n.T(row.labelKey)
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
					id:       row.id,
					section:  id,
					labelKey: row.labelKey,
					hintKey:  row.hintKey,
					hintText: hint,
					hasHint:  hint != "",
				})
			}
		}
	}
	return out
}
