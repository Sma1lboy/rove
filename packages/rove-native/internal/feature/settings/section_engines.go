package settings

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func init() {
	registerSection(sectionDef{
		id:          "engines",
		icon:        "robot",
		view:        enginesView,
		search:      enginesSearch,
		searchModel: enginesSearchModel,
	})
}

func enginesSearch() []searchRow {
	return []searchRow{
		{id: "engines.list", labelKey: "settings.engines.list", hintKey: "settings.engines.hint", keywords: "engines agents claude codex gemini opencode 引擎 智能体"},
		{id: "engines.integrations", labelKey: "settings.engines.integrationsTitle", hintKey: "settings.engines.integrationsHint", keywords: "hooks integrations install uninstall activity 钩子 接入 引擎"},
		{id: "engines.skill", labelKey: "settings.engines.skillTitle", hintKey: "settings.engines.skillHint", keywords: "skill engines rove 技能 引擎"},
		{id: "engines.permissionBypass", labelKey: "settings.engines.permissionBypass", hintKey: "settings.engines.permissionBypassHint", keywords: "permission bypass skip prompts 权限 跳过 确认"},
		{id: "engines.absent", labelKey: "settings.engines.notInstalled", keywords: "missing install unavailable 未安装 不可用 安装 引擎"},
		{id: "engines.profiles", labelKey: "settings.engines.profiles", hintKey: "settings.engines.profilesNone", keywords: "profiles engine account 配置档 登录"},
		{id: "engines.botEndpoint", labelKey: "settings.engines.botEndpoint", hintKey: "settings.engines.botEndpointHint", keywords: "claude bot endpoint key model gateway 端点 模型"},
	}
}

func enginesSearchModel(m *model) []searchRow {
	es := enginesFor(m)
	es.ensure()
	data := es.data.Get()
	rows := make([]searchRow, 0, len(data.Engines))
	for _, e := range data.Engines {
		engine := e
		rows = append(rows, searchRow{
			id:       "engines.item:" + engine.ID,
			label:    func() string { return engine.Name },
			hint:     func() string { return engine.ID },
			keywords: "engine agent " + engine.ID + " " + engine.Name,
		})
	}
	return rows
}

func enginesView(app *state.App, m *model) {
	es := enginesFor(m)
	if c := ui.Current(); c != nil {
		es.ctx = c
	}
	es.ensure()
	ui.Show(func() bool { return es.loaded.Get() == 1 }, func() {
		enginesBody(app, m, es)
	}, func() {
		enginesStatus(app, es)
	})
}

func enginesStatus(app *state.App, es *engineState) {
	sz := kit.Type(app)
	ui.Column().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Start)).Children(func() {
		ui.Show(func() bool { return es.loaded.Get() == 0 }, func() {
			ui.Text(tr("settings.loading")).Style(
				s.FontSize(sz.Body),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}, func() {
			ui.Text(func() string { return tf("settings.engines.loadFailed", "error", es.err.Get()) }).Style(
				s.FontSize(sz.Body), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Error }),
			)
			kit.Button(app, kit.ButtonProps{Key: "engines-retry", Label: tr("settings.retry"), OnClick: func() {
				es.err.Set("")
				es.loaded.Set(0)
				go es.load()
			}})
		})
	})
}
