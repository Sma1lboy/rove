package settings

import (
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func init() {
	registerSection(sectionDef{
		id:     "dev",
		icon:   "code",
		view:   devView,
		search: devSearch,
	})
}

func devSearch() []searchRow {
	return []searchRow{
		{id: "dev.remoteProjects", labelKey: "settings.dev.remote", hintKey: "settings.dev.remoteHint", keywords: "remote ssh experimental dev 远程项目"},
		{id: "dev.dispatcher", labelKey: "settings.dev.dispatcher", hintKey: "settings.dev.dispatcherHint", keywords: "dispatcher field notes note experimental dev 现场笔记"},
		{id: "dev.restart", labelKey: "settings.dev.restart", hintKey: "settings.dev.restartHint", keywords: "restart daemon backend dev 重启"},
		{id: "dev.reset", labelKey: "settings.dev.reset", hintKey: "settings.dev.resetHint", keywords: "reset wipe clear state.json tasks.json dev 重置"},
		{id: "dev.takes", labelKey: "settings.voice.takes.title", hintKey: "settings.voice.takes.hint", keywords: "voice takes dictation 语音记录"},
	}
}

type devState struct {
	busy       *ui.Signal[bool]
	askRestart *ui.Signal[bool]
	askReset   *ui.Signal[bool]
}

func devFor(m *model) *devState {
	return m.stateOf("dev", func() any {
		return &devState{
			busy:       ui.NewSignal(false),
			askRestart: ui.NewSignal(false),
			askReset:   ui.NewSignal(false),
		}
	}).(*devState)
}

func (ds *devState) run(m *model, op string, ask *ui.Signal[bool], done func()) {
	if ds.busy.Peek() {
		return
	}
	ds.busy.Set(true)
	kit.Go(m.app, 30*time.Second, op, map[string]any{}, func(_ any, err error) {
		ds.busy.Set(false)
		if err != nil {
			kit.Toast(m.ctx, "error", kit.ErrorText(err))
			return
		}
		ask.Set(false)
		done()
	})
}

func devView(app *state.App, m *model) {
	ds := devFor(m)
	settingGroup(app, "settings.dev.experimental",
		func() {
			m.toggleRow(app, "dev.remoteProjects", "settings.dev.remote", "settings.dev.remoteHint", "remoteProjects", false)
		},
		func() {
			m.toggleRow(app, "dev.dispatcher", "settings.dev.dispatcher", "settings.dev.dispatcherHint", "dispatcher", false)
		},
	)
	settingGroupFoot(app, "", tr("settings.dev.doctorHint"),
		func() {
			settingRow(app, "dev.restart", tr("settings.dev.restart"), tr("settings.dev.restartHint"), func() {
				kit.Button(app, kit.ButtonProps{Key: "dev-restart-button", Label: tr("settings.dev.restartAction"), Disabled: ds.busy.Get, OnClick: func() {
					ds.askReset.Set(false)
					ds.askRestart.Set(true)
				}})
			})
			ui.Show(ds.askRestart.Get, func() {
				ui.Column().Style(s.Width(s.Fill), s.Padding(0, 14, 12, 14)).Children(func() {
					pageConfirm(app, "dev-restart", tr("settings.dev.restartTitle"), tr("settings.dev.restartBody"), tr("settings.dev.restartAction"), false, ds.busy.Get, func() { ds.askRestart.Set(false) }, func() {
						ds.run(m, "daemon.restart", ds.askRestart, func() { kit.Toast(m.ctx, "", i18n.Peek("settings.dev.restartDone")) })
					})
				})
			}, func() {})
		},
		func() {
			settingRow(app, "dev.reset", tr("settings.dev.reset"), tr("settings.dev.resetHint"), func() {
				kit.Button(app, kit.ButtonProps{Key: "dev-reset-button", Label: tr("settings.dev.resetAction"), Disabled: ds.busy.Get, OnClick: func() {
					ds.askRestart.Set(false)
					ds.askReset.Set(true)
				}})
			})
			ui.Show(ds.askReset.Get, func() {
				ui.Column().Style(s.Width(s.Fill), s.Padding(0, 14, 12, 14)).Children(func() {
					pageConfirm(app, "dev-reset", tr("settings.dev.resetTitle"), tr("settings.dev.resetBody"), tr("settings.dev.resetAction"), true, ds.busy.Get, func() { ds.askReset.Set(false) }, func() {
						ds.run(m, "dev.reset", ds.askReset, func() {
							kit.Toast(m.ctx, "", i18n.Peek("settings.dev.resetDone"))
							go m.reload()
							app.RefreshTasks()
						})
					})
				})
			}, func() {})
		},
	)
	takes := voiceTakesGroup(app, m)
	registerRowRef(app, "dev.takes", &takes)
}
