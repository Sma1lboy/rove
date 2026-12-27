package settings

import (
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature/update"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type updateInfo struct {
	HasUpdate bool   `json:"hasUpdate"`
	Latest    string `json:"latest"`
	Source    *struct {
		Commit string `json:"commit"`
	} `json:"source"`
}

type updateReply struct {
	Current string      `json:"current"`
	Info    *updateInfo `json:"info"`
}

type updatePhase int

const (
	updateIdle updatePhase = iota
	updateChecking
	updateDone
	updateFailed
)

type updatesState struct {
	phase *ui.Signal[updatePhase]
	reply *ui.Signal[updateReply]
	gen   int
}

func updatesFor(m *model) *updatesState {
	return m.stateOf("about.updates", func() any {
		return &updatesState{
			phase: ui.NewSignal(updateIdle),
			reply: ui.NewSignalFunc(updateReply{}, nil),
		}
	}).(*updatesState)
}

func (st *updatesState) label(version string) string {
	r := st.reply.Get()
	if version != r.Current || r.Info == nil || r.Info.Source == nil {
		return version
	}
	label := version + " · " + i18n.T("settings.about.sourceBuild")
	if r.Info.Source.Commit != "" {
		label += " " + r.Info.Source.Commit
	}
	return label
}

func (st *updatesState) reset() {
	st.gen++
	st.phase.Set(updateIdle)
}

func (st *updatesState) check(m *model) {
	if st.phase.Peek() == updateChecking {
		return
	}
	st.gen++
	gen := st.gen
	st.phase.Set(updateChecking)
	args := map[string]any{
		"force":   true,
		"locale":  i18n.LocalePeek(),
		"channel": m.peek().str("updateChannel", "latest"),
	}
	kit.Go(m.app, 45*time.Second, "update.check", args, func(reply updateReply, err error) {
		if st.gen != gen {
			return
		}
		if err != nil {
			st.phase.Set(updateFailed)
			return
		}
		st.reply.Set(reply)
		st.phase.Set(updateDone)
		update.Sync(m.app, args["channel"].(string))
	})
}

func (st *updatesState) hasUpdate() bool {
	info := st.reply.Get().Info
	return st.phase.Get() == updateDone && info != nil && info.HasUpdate
}

func (st *updatesState) versions() string {
	r := st.reply.Get()
	if r.Info == nil {
		return ""
	}
	return i18n.T("settings.about.current") + " v" + st.label(r.Current) +
		" · " + i18n.T("settings.about.latest") + " v" + r.Info.Latest
}

func updateRows(app *state.App, m *model, st *updatesState) {
	ui.Watch(func() string { return m.current().str("updateChannel", "latest") }, func(_, _ string) { st.reset() })
	m.selectChoicesRow(app, "about.updateChannel", "settings.about.updateChannel", "settings.about.updateChannelHint", "updateChannel", "latest",
		[]string{"latest", "next", "nightly"}, labelOfT("settings.about.updateChannel_"), nil)
	rowDivider(app)
	m.toggleRow(app, "about.updateNotify", "settings.about.updateNotify", "settings.about.updateNotifyHint", "updateNotify", true)
	rowDivider(app)
	settingRow(app, "about.updateCheck", tr("settings.about.updates"), tr("settings.about.checkHint"), func() {
		ui.Show(st.hasUpdate, func() {
			kit.Button(app, kit.ButtonProps{Key: "about-open-update", Label: tr("settings.about.openUpdatePage"), OnClick: func() {
				app.Page.Set("update")
			}})
		}, func() {})
		checking := func() bool { return st.phase.Get() == updateChecking }
		kit.Button(app, kit.ButtonProps{Key: "about-check", Label: func() string {
			if checking() {
				return i18n.T("settings.about.checking")
			}
			return i18n.T("settings.about.checkAction")
		}, Disabled: checking, OnClick: func() { st.check(m) }})
	})
	ui.Show(func() bool { p := st.phase.Get(); return p == updateDone || p == updateFailed }, func() {
		rowDivider(app)
		updateResultRow(app, st)
	}, func() {})
}

func updateResultRow(app *state.App, st *updatesState) {
	sz := kit.Type(app)
	known := func() *updateInfo {
		if st.phase.Get() != updateDone {
			return nil
		}
		return st.reply.Get().Info
	}
	muted := func() s.Color { return app.Palette.Get().Muted }
	ui.Row().Style(
		s.Width(s.Fill), s.MinHeight(52), s.Padding(10, 14), s.Gap(16),
		s.Align(s.Center), s.Justify(s.SpaceBetween),
	).Key("about-update-result").Children(func() {
		ui.Column().Style(s.Grow(1), s.MinWidth(140), s.Gap(2)).Children(func() {
			ui.Text(func() string {
				info := known()
				switch {
				case info == nil:
					return i18n.T("settings.about.latestUnknown")
				case info.HasUpdate:
					return tf("settings.about.available", "version", info.Latest)
				case info.Source != nil:
					return i18n.T("settings.about.sourceNote")
				}
				return i18n.T("settings.about.upToDate")
			}).Style(
				s.FontSize(sz.Body), s.FontWeight(s.Medium), s.Wrap(true),
				s.TextColor(func() s.Color {
					p, info := app.Palette.Get(), known()
					switch {
					case info == nil || info.Source != nil:
						return p.Muted
					case info.HasUpdate:
						return p.Warning
					}
					return p.Success
				}),
			)
			ui.Show(func() bool { info := known(); return info != nil && info.HasUpdate }, func() {
				ui.Text("rove update").Style(s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.TextColor(muted))
			}, func() {
				ui.Show(func() bool { info := known(); return info != nil && info.Source != nil }, func() {
					ui.Text(st.versions).Style(s.FontSize(sz.Meta), s.Wrap(true), s.TextColor(muted))
				}, func() {})
			})
		})
		ui.Show(func() bool { info := known(); return info != nil && info.Source == nil }, func() {
			ui.Text(st.versions).Style(
				s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.SingleLine(true), s.MaxWidth(360), s.TextColor(muted),
			)
		}, func() {})
	})
}
