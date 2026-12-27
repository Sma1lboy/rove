package settings

import (
	"strconv"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func upToDate(app *state.App) {
	ui.Text(tr("settings.engines.upToDate")).Style(
		s.FontSize(kit.Type(app).Meta),
		s.TextColor(func() s.Color { return app.Palette.Get().Success }),
	)
}

func countLabel(key string, count func() int) func() string {
	return func() string { return tf(key, "count", strconv.Itoa(count())) }
}

func ratioLabel(installed, total int) string {
	return tf("settings.engines.integrationsSummary", "installed", strconv.Itoa(installed), "total", strconv.Itoa(total))
}

func hookedEngines(es *engineState) []engineInfo {
	var out []engineInfo
	for _, e := range es.enginesWhere(true) {
		if e.Hooks != "unsupported" {
			out = append(out, e)
		}
	}
	return out
}

func integrationCounts(es *engineState) (installed, total, needInstall int) {
	for _, e := range hookedEngines(es) {
		if e.BinaryFound != nil && !*e.BinaryFound {
			continue
		}
		total++
		if e.Hooks == "installed" {
			installed++
		}
	}
	return installed, total, total - installed
}

func onDiskHooks(es *engineState) int {
	n := 0
	for _, e := range hookedEngines(es) {
		if e.Hooks != "not-installed" {
			n++
		}
	}
	return n
}

func integrationsSection(app *state.App, es *engineState) {
	need := func() int {
		_, _, n := integrationCounts(es)
		return n
	}
	ui.Show(func() bool { return len(hookedEngines(es)) > 0 }, func() {
		group := settingGroupFoot(app, "settings.engines.integrationsTitle", tr("settings.engines.integrationsHint"), func() {
			settingRow(app, "engines.integrations", func() string {
				installed, total, _ := integrationCounts(es)
				return ratioLabel(installed, total)
			}, nil, func() {
				ui.Show(func() bool { return need() > 0 }, func() {
					kit.Button(app, kit.ButtonProps{Key: "engines-integrations-install", Label: countLabel("settings.engines.integrationsInstall", need), Tone: kit.Primary, Disabled: es.integrationsBusy.Get, OnClick: func() { es.runIntegrations("engines.hooks.install") }})
				}, func() { upToDate(app) })
				ui.Show(func() bool { return onDiskHooks(es) > 0 }, func() {
					kit.Button(app, kit.ButtonProps{Key: "engines-integrations-remove", Label: countLabel("settings.engines.integrationsRemove", func() int { return onDiskHooks(es) }), Disabled: es.integrationsBusy.Get, OnClick: func() { es.runIntegrations("engines.hooks.uninstall") }})
				}, func() {})
			})
		})
		registerRowRef(app, "engines.integrations", &group)
	}, func() {})
}

func skillSection(app *state.App, es *engineState) {
	counts := func() (installed, total int) {
		for _, e := range es.enginesWhere(true) {
			if e.Skill == "unsupported" {
				continue
			}
			total++
			if e.Skill == "installed" {
				installed++
			}
		}
		return
	}
	need := func() int {
		installed, total := counts()
		return total - installed
	}
	settingGroupFoot(app, "settings.engines.skillTitle", tr("settings.engines.skillHint"), func() {
		settingRow(app, "engines.skill", func() string {
			installed, total := counts()
			if total == 0 {
				return tr("settings.engines.noSkillable")()
			}
			return ratioLabel(installed, total)
		}, nil, func() {
			ui.Show(func() bool { return need() > 0 }, func() {
				kit.Button(app, kit.ButtonProps{Key: "engines-skill-install", Label: countLabel("settings.engines.skillInstallN", need), Tone: kit.Primary, OnClick: es.installSkill})
			}, func() {
				ui.Show(func() bool {
					_, total := counts()
					return total > 0
				}, func() { upToDate(app) }, func() {})
			})
		})
	})
}
