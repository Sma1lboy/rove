package settings

import (
	"context"
	"strconv"
	"time"

	s "github.com/egoist/mygo/style"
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
		{id: "dev.experimental", labelKey: "settings.dev.experimental", keywords: "dev experimental remote dispatcher 开发者 实验"},
		{id: "dev.restart", labelKey: "settings.dev.restart", hintKey: "settings.dev.restartHint", keywords: "restart daemon 重启"},
		{id: "dev.reset", labelKey: "settings.dev.reset", hintKey: "settings.dev.resetHint", keywords: "reset state 重置"},
		{id: "dev.takes", labelKey: "settings.dev.takes", hintKey: "settings.dev.takesHint", keywords: "voice takes dictation 语音记录"},
	}
}

type voiceStage struct {
	Stage string `json:"stage"`
	Text  string `json:"text"`
}

type voiceTake struct {
	At      float64      `json:"at"`
	Seconds float64      `json:"seconds"`
	Text    string       `json:"text"`
	Ms      *float64     `json:"ms"`
	Reason  string       `json:"reason"`
	Error   string       `json:"error"`
	Backend string       `json:"backend"`
	Stages  []voiceStage `json:"stages"`
}

type voiceTakes struct {
	Takes []voiceTake `json:"takes"`
}

type devState struct {
	app        *state.App
	ctx        *ui.Context
	takes      *loader[voiceTakes]
	asked      *ui.Signal[bool]
	busy       *ui.Signal[bool]
	err        *ui.Signal[string]
	askRestart *ui.Signal[bool]
	askReset   *ui.Signal[bool]
}

func devFor(m *model) *devState {
	return m.stateOf("dev", func() any {
		app := m.app
		return &devState{
			app:        app,
			takes:      newLoader[voiceTakes](app, "voice.takes", nil),
			asked:      ui.NewSignal(false),
			busy:       ui.NewSignal(false),
			err:        ui.NewSignal(""),
			askRestart: ui.NewSignal(false),
			askReset:   ui.NewSignal(false),
		}
	}).(*devState)
}

func (ds *devState) run(op, okMsg string) {
	ds.busy.Set(true)
	ds.err.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		err := ds.app.Client.Request(ctx, op, map[string]any{}, nil)
		ds.app.Post(func() {
			ds.busy.Set(false)
			if err != nil {
				msg := errorText(err)
				ds.err.Set(msg)
				if ds.ctx != nil {
					ds.ctx.AddToast(ui.Toast{Title: msg, Type: "error"})
				}
				return
			}
			if ds.ctx != nil && okMsg != "" {
				ds.ctx.AddToast(ui.Toast{Title: okMsg})
			}
		})
	}()
}

func devView(app *state.App, m *model) {
	sz := typeScale(app)
	ds := devFor(m)
	if c := ui.Current(); c != nil {
		ds.ctx = c
	}

	confirmDialog(app, "dev-restart", ds.askRestart,
		func() string { return i18n.T("settings.dev.restart") },
		func() string { return i18n.T("settings.dev.restartBody") },
		func() string { return i18n.T("settings.dev.restartAction") }, false,
		func() { ds.run("daemon.restart", i18n.Peek("settings.dev.restartDone")) })
	confirmDialog(app, "dev-reset", ds.askReset,
		func() string { return i18n.T("settings.dev.reset") },
		func() string { return i18n.T("settings.dev.resetBody") },
		func() string { return i18n.T("settings.dev.resetAction") }, true,
		func() { ds.run("dev.reset", i18n.Peek("settings.dev.resetDone")) })

	experimentalGroup := settingGroup(app, "settings.dev.experimental",
		func() {
			m.toggleRow(app, "dev.remote", "settings.dev.remote", "settings.dev.remoteHint", "remoteProjects", false)
		},
		func() {
			m.toggleRow(app, "dev.dispatcher", "settings.dev.dispatcher", "settings.dev.dispatcherHint", "dispatcher", false)
		},
	)
	registerRowRef(app, "dev.experimental", &experimentalGroup)

	settingGroupFoot(app, "settings.dev.groupMaintenance", tr("settings.dev.doctorHint"),
		func() {
			settingRow(app, "dev.restart", tr("settings.dev.restart"), tr("settings.dev.restartHint"), func() {
				settingButton(app, "dev-restart-button", tr("settings.dev.restartAction"), false, func() bool { return ds.busy.Get() }, func() {
					ds.askRestart.Set(true)
				})
			})
		},
		func() {
			settingRow(app, "dev.reset", tr("settings.dev.reset"), tr("settings.dev.resetHint"), func() {
				dangerButton(app, "dev-reset-button", tr("settings.dev.resetAction"), func() bool { return ds.busy.Get() }, func() {
					ds.askReset.Set(true)
				})
			})
		},
	)

	settingGroupFoot(app, "settings.dev.takes", tr("settings.dev.takesHint"), func() {
		ui.Column().Style(s.Width(s.Fill)).Children(func() {
			settingRow(app, "dev.takes.load", tr("settings.dev.takesLoadRow"), nil, func() {
				ui.Text(func() string {
					if ds.takes.loaded.Get() == 1 {
						return tf("settings.dev.voiceTakesCount", "count", strconv.Itoa(len(ds.takes.data.Get().Takes)))
					}
					return ""
				}).Style(
					s.FontSize(sz.Meta),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				ui.Show(func() bool { return !ds.asked.Get() }, func() {
					settingButton(app, "dev-takes-load", tr("settings.dev.takesLoad"), false, nil, func() {
						ds.asked.Set(true)
						ds.takes.ensure()
					})
				}, func() {
					settingButton(app, "dev-takes-refresh", tr("settings.dev.takesRefresh"), false,
						func() bool { return ds.takes.loaded.Get() == 0 }, func() {
							ds.takes.reset()
						})
				})
			})
			ui.Show(func() bool { return ds.asked.Get() }, func() {
				rowDivider(app)
				ui.Show(func() bool { return ds.takes.loaded.Get() == 1 }, func() {
					rows := func() []indexedTake {
						takes := ds.takes.data.Get().Takes
						out := make([]indexedTake, 0, len(takes))
						for i, t := range takes {
							out = append(out, indexedTake{Index: i, Take: t})
						}
						return out
					}
					ui.Show(func() bool { return len(rows()) == 0 }, func() {
						ui.Row().Style(s.Width(s.Fill), s.Padding(10, 14)).Children(func() {
							ui.Text(tr("settings.dev.takesEmpty")).Style(
								s.FontSize(sz.Meta),
								s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
							)
						})
					}, func() {
						ui.Column().Style(s.Width(s.Fill), s.Gap(0)).Children(func() {
							ui.For(rows, func(it indexedTake) int { return it.Index }, func(it indexedTake) {
								withDivider(app, func() bool { return it.Index == 0 }, func() {
									takeRow(app, it.Take)
								})
							})
						})
					})
				}, func() {
					ui.Column().Style(s.Padding(10, 14)).Children(func() {
						loaderStatus(app, ds.takes, "dev-takes", "settings.dev.voiceTakesFailed", func() {
							ds.takes.reset()
						})
					})
				})
			}, func() {})
		})
	})

	ui.Show(func() bool { return ds.err.Get() != "" }, func() {
		ui.Text(func() string { return ds.err.Get() }).Style(
			s.FontSize(sz.Meta), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Error }),
		)
	}, func() {})
}

type indexedTake struct {
	Index int
	Take  voiceTake
}

func takeRow(app *state.App, t voiceTake) {
	sz := typeScale(app)
	summary := func() string {
		if t.Error != "" {
			return tf("settings.dev.takesFailed", "error", t.Error)
		}
		if t.Reason != "" {
			return t.Reason
		}
		if t.Text == "" {
			return i18n.T("settings.dev.takesNone")
		}
		return t.Text
	}
	meta := func() string {
		out := strconv.FormatFloat(t.Seconds, 'f', 1, 64) + "s"
		if t.Ms != nil {
			out += " · " + strconv.FormatFloat(*t.Ms, 'f', 0, 64) + " ms"
		}
		if t.Backend != "" {
			out += " · " + tf("settings.dev.takesBackend", "backend", t.Backend)
		}
		return out
	}
	ui.Row().Style(s.Width(s.Fill), s.Padding(8, 14), s.Gap(10), s.Align(s.Center)).Children(func() {
		ui.Text(summary).Style(
			s.FontSize(sz.Meta), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Text(meta).Style(
			s.FontSize(sz.Meta), s.Shrink(0),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	})
}
