package mods

import (
	"strings"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/controls"
	"rove-native/internal/i18n"
	shared "rove-native/internal/modshared"
	"rove-native/internal/state"
)

func modsDialogs(app *state.App, m *Model) {
	controls.ConfirmDialog(app, m.RemoveOpen,
		func() string {
			title, _, _ := shared.RemoveCopy(m.RemoveName.Get(), m.RemoveLinked.Get())
			return title
		},
		func() string {
			_, body, _ := shared.RemoveCopy(m.RemoveName.Get(), m.RemoveLinked.Get())
			return body
		},
		func() string {
			_, _, action := shared.RemoveCopy(m.RemoveName.Get(), m.RemoveLinked.Get())
			return action
		},
		func() bool { return m.BusyAction.Get() != "" },
		func() string { return m.Err.Get() },
		m.confirmRemove,
		m.cancelRemove,
	)
	controls.ConfirmDialog(app, m.InstallOpen,
		func() string {
			title, _, _ := shared.InstallCopy(strings.TrimSpace(m.InstallSpec.Get()))
			return title
		},
		func() string {
			_, body, _ := shared.InstallCopy(strings.TrimSpace(m.InstallSpec.Get()))
			return body
		},
		func() string {
			_, _, action := shared.InstallCopy(strings.TrimSpace(m.InstallSpec.Get()))
			return action
		},
		func() bool { return m.BusyAction.Get() != "" },
		func() string { return m.Err.Get() },
		func() { m.install(strings.TrimSpace(m.InstallSpec.Get())) },
		m.cancelInstall,
	)
	ui.Dialog(m.WidgetsOpen, func(panel ui.Element) {
		panel.Label(func() string { return i18n.T("mods.widgetsDialog") }).Style(controls.DialogPanelStyle(app, 560))
		ui.Dynamic(func() { widgetsDialogContent(app, m) })
	})
}
