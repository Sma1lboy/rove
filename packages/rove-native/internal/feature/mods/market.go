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

const flowName = "GitHub Flow"

func marketTab(app *state.App, m *Model, reg *feature.Registry) {
	market := m.Market.Peek()
	builtins := m.Builtins.Peek()
	var flow *shared.MarketEntry
	for i := range market.Entries {
		if strings.EqualFold(market.Entries[i].Ref, shared.FlowRef) {
			flow = &market.Entries[i]
		}
	}
	var kanban *shared.Builtin
	for i := range builtins.Rows {
		if builtins.Rows[i].ID == "kanban" {
			kanban = &builtins.Rows[i]
		}
	}
	flowOn := (flow != nil && flow.Installed) || shared.HasFlow(m.Plugins.Peek().Rows)
	if !market.Loaded {
		kit.Note(app, i18n.T("mods.loading"))
	} else if market.Err != "" {
		failedLine(app, "mods-market-retry", market.Err, m.loadMarket)
	}
	wanted := m.Featured.Peek()
	if wanted == "" {
		wanted = "flow"
		if flowOn && kanban != nil && !kanban.Installed {
			wanted = "kanban"
		}
	}
	shown := ""
	switch {
	case wanted == "flow" && flow != nil, wanted == "kanban" && kanban != nil:
		shown = wanted
	case market.Loaded && flow != nil:
		shown = "flow"
	case market.Loaded && kanban != nil:
		shown = "kanban"
	}
	switch shown {
	case "flow":
		featured(app, m, "flow", flowName, i18n.T("mods.flow.meta"), "brand-github", func() { flowActions(app, m, flow.Ref, flowOn) })
	case "kanban":
		featured(app, m, "kanban", kanban.Name, i18n.T("mods.builtin"), "layout-kanban", func() { kanbanActions(app, m, reg, *kanban) })
	}
	group(app, i18n.T("mods.also"), func() {
		if market.Offline {
			clamped(app, i18n.T("mods.market.offline"))
		}
		grid(func() {
			if flow != nil && shown != "flow" {
				meta := i18n.T("mods.market.byRove")
				if flowOn {
					meta = i18n.T("mods.installed")
				}
				modCard(app, modCardProps{Key: "mods-flow-card", Name: flowName, Glyph: "brand-github", Meta: meta, Desc: i18n.T("mods.flow.try"),
					Action: previewButton(app, m, "flow")})
			}
			for _, row := range builtins.Rows {
				switch {
				case row.ID != "kanban":
					builtinCard(app, m, row)
				case shown != "kanban":
					modCard(app, modCardProps{Key: "mods-market-builtin:kanban", Name: row.Name, Glyph: "layout-kanban",
						Meta: i18n.T("mods.builtin"), Desc: i18n.T("mods.kanban.line"), Action: previewButton(app, m, "kanban")})
				}
			}
			for _, entry := range market.Entries {
				if flow == nil || entry.Ref != flow.Ref {
					entryCard(app, m, entry)
				}
			}
			modCard(app, modCardProps{Key: "mods-make", Name: i18n.T("mods.makeName"), Glyph: "terminal", Meta: i18n.T("mods.makeMeta"), Desc: i18n.T("mods.makeDesc"),
				Action: func() {
					button(app, "mods-make-go", func() string { return i18n.T("mods.makeGo") }, kit.Neutral, nil, func() {
						feature.OpenNewSession(app, state.NewSessionSeed{Prompt: i18n.Peek("mods.makePrompt"), Ungrouped: true})
					})
				}})
		})
	})
	installFromGithub(app, m)
}

func previewButton(app *state.App, m *Model, id string) func() {
	return func() {
		button(app, "mods-"+id+"-preview", func() string { return i18n.T("mods.preview") }, kit.Neutral, nil, func() { m.showFeature(id) })
	}
}

func entryCard(app *state.App, m *Model, entry shared.MarketEntry) {
	meta := i18n.T("mods.market.byRove")
	if !entry.FirstParty {
		meta, _, _ = strings.Cut(entry.Ref, "/")
		if entry.Stars != nil {
			meta += " · ★ " + strconv.Itoa(*entry.Stars)
		}
	}
	modCard(app, modCardProps{
		Key: "mods-market:" + entry.Ref, Name: shared.MarketName(entry.Ref), Meta: meta, Desc: entry.Desc,
		Action: func() {
			if entry.Installed {
				kit.Note(app, i18n.T("mods.installed"))
				return
			}
			button(app, "mods-market-review:"+entry.Ref, func() string { return i18n.T("mods.market.review") }, kit.Neutral,
				func() bool { return m.busy() }, func() { m.openInstall(entry.Ref) })
		},
	})
}

// featured is the large card with its example board; narrow windows stack it.
func featured(app *state.App, m *Model, id, name, meta, glyph string, actions func()) {
	ui.Row().Style(panelAttr(app, 20), s.Width(s.Fill), s.Wrap(true), s.Gap(24), s.Align(s.Start)).Key("mods-feature:" + id).Children(func() {
		ui.Column().Style(s.Width(272), s.NoShrink(true), s.Gap(12)).Children(func() {
			cardHead(app, modCardProps{Name: name, Meta: meta, Glyph: glyph})
			titleText(app, i18n.T("mods."+id+".line"))
			clamped(app, i18n.T("mods."+id+".desc"))
			actions()
		})
		ui.Column().Style(s.Grow(1), s.Basis(400), s.MinWidth(0)).Children(func() {
			exampleBoard(app, m, id, name)
		})
	})
}

func actionRow(children func()) {
	ui.Row().Style(s.Wrap(true), s.Gap(16), s.Align(s.Center)).Children(children)
}

func flowActions(app *state.App, m *Model, ref string, installed bool) {
	actionRow(func() {
		if installed {
			kit.SuccessLine(app, i18n.T("mods.installed"))
		} else {
			button(app, "mods-flow-review", func() string { return i18n.T("mods.market.review") }, kit.Primary, nil, func() { m.openInstall(ref) })
		}
		manifestLink(app, "mods-flow-manifest", "mods.manifest", ref)
	})
	clamped(app, i18n.T("mods.needsGithub"))
}

func manifestLink(app *state.App, key, label, ref string) {
	href := shared.ManifestURL(ref)
	if href == "" {
		return
	}
	kit.Link(app, key, func() string { return i18n.T(label) }, func() {
		if c := ui.Current(); c != nil {
			c.OpenURL(href)
		}
	})
}

func kanbanActions(app *state.App, m *Model, reg *feature.Registry, row shared.Builtin) {
	busy := func() bool { return m.busy() }
	actionRow(func() {
		if !row.Installed {
			button(app, "mods-kanban-enable", func() string { return i18n.T("mods.enable") }, kit.Primary, busy, func() { m.setBuiltin(row, true) })
			return
		}
		if _, ok := reg.Page("kanban"); ok {
			button(app, "mods-kanban-open", func() string { return i18n.T("mods.open") }, kit.Primary, nil, func() { app.Page.Set("kanban") })
		}
		kit.LinkOff(app, "mods-kanban-off", func() string { return i18n.T("mods.turnOff") }, busy, func() { m.setBuiltin(row, false) })
	})
}
