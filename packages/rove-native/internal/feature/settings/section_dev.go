package settings

import (
	"context"
	"rove-native/internal/kit"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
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
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		err := m.app.Client.Request(ctx, op, map[string]any{}, nil)
		m.app.Post(func() {
			ds.busy.Set(false)
			if err != nil {
				kit.Toast(m.ctx, "error", errorText(err))
				return
			}
			ask.Set(false)
			done()
		})
	}()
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
				settingButton(app, "dev-restart-button", tr("settings.dev.restartAction"), false, ds.busy.Get, func() {
					ds.askReset.Set(false)
					ds.askRestart.Set(true)
				})
			})
			confirmInline(app, "dev-restart", ds.askRestart, tr("settings.dev.restartBody"), tr("settings.dev.restartAction"), false, ds.busy.Get, func() {
				ds.run(m, "daemon.restart", ds.askRestart, func() { kit.Toast(m.ctx, "", i18n.Peek("settings.dev.restartDone")) })
			})
		},
		func() {
			settingRow(app, "dev.reset", tr("settings.dev.reset"), tr("settings.dev.resetHint"), func() {
				settingButton(app, "dev-reset-button", tr("settings.dev.resetAction"), false, ds.busy.Get, func() {
					ds.askRestart.Set(false)
					ds.askReset.Set(true)
				})
			})
			confirmInline(app, "dev-reset", ds.askReset, tr("settings.dev.resetBody"), tr("settings.dev.resetAction"), true, ds.busy.Get, func() {
				ds.run(m, "dev.reset", ds.askReset, func() {
					kit.Toast(m.ctx, "", i18n.Peek("settings.dev.resetDone"))
					go m.reload()
					app.RefreshTasks()
				})
			})
		},
	)
	takes := voiceTakesGroup(app, m)
	registerRowRef(app, "dev.takes", &takes)
}
