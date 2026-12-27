package settings

import (
	"runtime/debug"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/desktop"
	"rove-native/internal/state"
)

func init() {
	registerSection(sectionDef{
		id:     "about",
		icon:   "info-circle",
		view:   aboutView,
		search: aboutSearch,
	})
}

func aboutSearch() []searchRow {
	return []searchRow{
		{id: "about.daemon", labelKey: "settings.about.daemon", hintKey: "settings.desc.about", keywords: "daemon version computer host build 守护进程 版本"},
		{id: "about.updateChannel", labelKey: "settings.about.updateChannel", hintKey: "settings.about.updateChannelHint", keywords: "update channel stable next nightly release 发布渠道 更新"},
		{id: "about.updateNotify", labelKey: "settings.about.updateNotify", hintKey: "settings.about.updateNotifyHint", keywords: "update notify version 更新通知"},
		{id: "about.updateCheck", labelKey: "settings.about.updates", hintKey: "settings.about.checkHint", keywords: "check for updates update npm upgrade 检查更新"},
		{id: "about.signIn", labelKey: "settings.about.signIn", keywords: "sign in login password token auth access security 登录 密码"},
		{id: "about.build", labelKey: "settings.about.build", keywords: "build version bundle client 版本 客户端"},
	}
}

type daemonInfo struct {
	DaemonVersion *string `json:"daemonVersion"`
	Stale         bool    `json:"stale"`
}

func aboutView(app *state.App, m *model) {
	daemon := loadStateFor[daemonInfo](m, "about.daemon", "daemon.info", nil)
	daemon.ensure()
	updates := updatesFor(m)

	settingGroup(app, "settings.about.groupRove",
		func() {
			settingRow(app, "about.computer", tr("settings.about.computer"), func() string {
				if h := app.Conn.Get().Hello; h != nil && h.Host != "" {
					return h.Host
				}
				return "—"
			}, nil)
		},
		func() {
			ui.Show(func() bool { return daemon.loaded.Get() == 1 }, func() {
				settingRow(app, "about.daemon", tr("settings.about.daemon"), func() string {
					d := daemon.data.Get()
					if d.DaemonVersion == nil || *d.DaemonVersion == "" {
						return tf("settings.about.daemonUnknown")
					}
					version := updates.label(*d.DaemonVersion)
					if d.Stale {
						return tf("settings.about.daemonStale", "version", version)
					}
					return tf("settings.about.daemonCurrent", "version", version)
				}, nil)
			}, func() {
				ui.Column().Style(s.Padding(10, 14)).Children(func() {
					loaderStatus(app, daemon, "about-daemon", "settings.about.loadFailed", daemon.reset)
				})
			})
		},
		func() { updateRows(app, m, updates) },
	)

	signInRows(app, m)

	settingGroup(app, "settings.about.client", func() {
		settingRow(app, "about.build", tr("settings.about.build"), func() string {
			var parts []string
			if h := app.Conn.Get().Hello; h != nil && h.RoveVersion != "" {
				parts = append(parts, "Rove "+h.RoveVersion)
			}
			if build := nativeBuild(); build != "" {
				parts = append(parts, build)
			}
			if len(parts) == 0 {
				return tf("settings.about.daemonUnknown")
			}
			return strings.Join(parts, " · ")
		}, nil)
	})
}

func nativeBuild() string {
	version := desktop.AppVersion
	info, ok := debug.ReadBuildInfo()
	if !ok {
		return version
	}
	for _, setting := range info.Settings {
		if setting.Key == "vcs.revision" && len(setting.Value) >= 10 {
			return strings.TrimSpace(version + " " + setting.Value[:10])
		}
	}
	return version
}
