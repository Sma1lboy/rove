package bots

import (
	"slices"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type listEngine struct {
	ID    string               `json:"id"`
	Name  string               `json:"name"`
	Ready *bool                `json:"ready"`
	Icon  *icons.RawEngineIcon `json:"icon"`

	Models []struct {
		ID    string `json:"id"`
		Label string `json:"label"`
	} `json:"models"`
	EffortLevels []string `json:"effortLevels"`
	AcceptsModel *bool    `json:"acceptsModel"`
}

type listEnginePick struct {
	rows          *ui.Signal[[]listEngine]
	chosen        *ui.Signal[string]
	rev           *ui.Signal[int]
	model, effort map[string]string
}

func (p *listEnginePick) init() {
	p.rows = ui.NewSignalFunc([]listEngine(nil), nil)
	p.chosen = ui.NewSignal("")
	p.rev = ui.NewSignal(0)
	p.model = map[string]string{}
	p.effort = map[string]string{}
}

func listLoadEngines(app *state.App, f *listNewForm) {
	kit.Go(app, 20*time.Second, "engines.list", map[string]any{"all": true}, func(reply struct {
		Engines []listEngine `json:"engines"`
	}, err error) {
		if err == nil {
			f.engines.rows.Set(reply.Engines)
		}
	})
}

func (p *listEnginePick) current(m *Model) (rows []listEngine, row listEngine, ok bool) {
	info := m.Engines.Get()
	_ = p.rev.Get()
	for _, e := range p.rows.Get() {
		if slices.Contains(info.Engines, e.ID) && (e.Ready == nil || *e.Ready) {
			if levels := info.EffortLevels[e.ID]; levels != nil {
				e.EffortLevels = levels
			}
			rows = append(rows, e)
		}
	}
	if info.DefaultEngine == "" || len(rows) == 0 {
		return rows, listEngine{}, false
	}
	want := p.chosen.Get()
	if want == "" {
		want = info.DefaultEngine
	}
	i := slices.IndexFunc(rows, func(e listEngine) bool { return e.ID == want })
	return rows, rows[max(i, 0)], true
}

func (p *listEnginePick) label(row listEngine) string {
	parts := []string{row.Name}
	if id := p.model[row.ID]; id != "" {
		name := id
		for _, model := range row.Models {
			if model.ID == id && model.Label != "" {
				name = model.Label
			}
		}
		parts = append(parts, name)
	}
	if effort := p.effort[row.ID]; effort != "" {
		parts = append(parts, effort)
	}
	return strings.Join(parts, " · ")
}

func (p *listEnginePick) args(m *Model, args map[string]any) {
	_, row, ok := p.current(m)
	if !ok {
		return
	}
	args["engine"] = row.ID
	if id := p.model[row.ID]; id != "" {
		args["model"] = id
	}
	if effort := p.effort[row.ID]; effort != "" {
		args["effort"] = effort
	}
}

func listEngineButton(app *state.App, m *Model, p *listEnginePick) {
	sz := kit.Type(app)
	ui.Dynamic(func() {
		rows, row, ok := p.current(m)
		if !ok {
			return
		}
		bump := func() { p.rev.Update(func(v int) int { return v + 1 }) }
		label := p.label(row)
		el := ui.Row().Key("botlist-engine").Style(s.Height(32), s.PaddingX(10), s.Gap(8), s.Align(s.Center), s.NoShrink(true), s.MaxWidth(260),
			listHover(app, 8, nil),
		).PopoverMenuButton(func(menu *ui.Menu) {
			for _, e := range rows {
				menu.Item(e.Name).Radio(e.ID == row.ID).OnClick(func() { p.chosen.Set(e.ID); bump() })
			}
			choose := func(title string, into map[string]string, ids, names []string) {
				menu.Submenu(title, func(sub *ui.Menu) {
					sub.Item(listPeek("default")).Radio(into[row.ID] == "").OnClick(func() { delete(into, row.ID); bump() })
					for i, id := range ids {
						sub.Item(names[i]).Radio(into[row.ID] == id).OnClick(func() { into[row.ID] = id; bump() })
					}
				})
			}
			if (row.AcceptsModel == nil || *row.AcceptsModel) && len(row.Models) > 0 {
				menu.Separator()
				var ids, names []string
				for _, model := range row.Models {
					name := model.Label
					if name == "" {
						name = model.ID
					}
					ids, names = append(ids, model.ID), append(names, name)
				}
				choose(listPeek("model"), p.model, ids, names)
			}
			if len(row.EffortLevels) > 0 {
				choose(listPeek("effort"), p.effort, row.EffortLevels, row.EffortLevels)
			}
		})
		el.Role(ui.RoleButton).Label(func() string { return i18n.T("bots.engine") }).Children(func() {
			kit.EngineMark(app, icons.ParseEngineIcon(row.Icon), row.Name, row.ID, 14)
			listStr(app, label, sz.Meta, listInk, s.SingleLine(true), s.Shrink(1))
			listIcon(app, "chevron-down", 12)
		})
	})
}
