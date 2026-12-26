package settings

import (
	"fmt"
	"math"
	"strconv"

	"rove-native/internal/state"
)

func init() {
	registerSection(sectionDef{
		id:     "notifications",
		icon:   "inbox",
		view:   notificationsView,
		search: notificationsSearch,
	})
}

func notificationsSearch() []searchRow {
	return []searchRow{
		{id: "notifications.toast", labelKey: "settings.notifications.toast", hintKey: "settings.notifications.toastHint", keywords: "toast popup notifications 通知 弹窗"},
		{id: "notifications.sound", labelKey: "settings.notifications.sound", hintKey: "settings.notifications.soundHint", keywords: "sound chime bell 声音 提示音"},
		{id: "notifications.soundVolume", labelKey: "settings.notifications.volume", keywords: "volume chime sound 音量"},
		{id: "notifications.crossTask", labelKey: "settings.notifications.crossTask", hintKey: "settings.notifications.crossTaskHint", keywords: "cross session notifications 跨会话 通知"},
		{id: "notifications.finishedAlerts", labelKey: "settings.notifications.finishedAlerts", hintKey: "settings.notifications.finishedAlertsHint", keywords: "finished turns alerts 回合 完成 提醒"},
		{id: "notifications.push", labelKey: "settings.notifications.push", hintKey: "settings.notifications.unsupported", keywords: "push web notifications 推送"},
	}
}

func notificationsView(app *state.App, m *model) {
	volumeOptions := func() []string {
		if opts := m.current().optionList("soundVolume"); len(opts) > 0 {
			return opts
		}
		return []string{"0.2", "0.4", "0.6", "0.8", "1"}
	}
	settingGroup(app, "",
		func() {
			m.toggleRow(app, "notifications.toast", "settings.notifications.toast", "settings.notifications.toastHint",
				"toast", true)
		},
		func() {
			m.toggleRow(app, "notifications.sound", "settings.notifications.sound", "settings.notifications.soundHint",
				"sound", true)
		},
		func() {
			m.selectRow(app, "notifications.soundVolume", "settings.notifications.volume", "", "soundVolume", "0.4",
				volumeOptions, func(v string) string {
					n, err := strconv.ParseFloat(v, 64)
					if err != nil {
						return v
					}
					return fmt.Sprintf("%d%%", int(math.Round(n*100)))
				}, func(v string) any {
					n, _ := strconv.ParseFloat(v, 64)
					return n
				})
		},
		func() {
			m.toggleRow(app, "notifications.crossTask", "settings.notifications.crossTask", "settings.notifications.crossTaskHint",
				"crossTask", true)
		},
		func() {
			m.toggleRow(app, "notifications.finishedAlerts", "settings.notifications.finishedAlerts", "settings.notifications.finishedAlertsHint",
				"finishedAlerts", true)
		},
		func() {
			readOnlyRow(app, "notifications.push", tr("settings.notifications.push"), tr("settings.notifications.unsupported"), nil)
		},
	)
}
