package mods

import (
	"strings"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	shared "rove-native/internal/modshared"
	"rove-native/internal/state"
)

func modsDialogs(app *state.App, m *Model) {
	busy := func() bool { return m.BusyAction.Get() != "" }
	errText := func() string { return m.DialogErr.Get() }
	remove := func() (string, string, string) { return shared.RemoveCopy(m.RemoveName.Get(), m.RemoveLinked.Get()) }
	kit.Confirm(app, kit.ConfirmProps{
		Key: "mods-remove", Open: m.RemoveOpen, Danger: true,
		Title:     func() string { title, _, _ := remove(); return title },
		Body:      func() string { _, body, _ := remove(); return body },
		Action:    func() string { _, _, action := remove(); return action },
		OnConfirm: m.confirmRemove, OnCancel: m.cancelRemove, Busy: busy, Error: errText,
	})
	spec := func() string { return strings.TrimSpace(m.Asking.Get()) }
	install := func() (string, string, string) { return shared.InstallCopy(spec()) }
	kit.Confirm(app, kit.ConfirmProps{
		Key: "mods-install", Open: m.InstallOpen,
		Title:     func() string { title, _, _ := install(); return title },
		Body:      func() string { _, body, _ := install(); return body },
		Action:    func() string { _, _, action := install(); return action },
		OnConfirm: func() { m.install(spec()) }, OnCancel: m.cancelInstall, Busy: busy, Error: errText,
		Extra: func() {
			ui.Dynamic(func() { manifestLink(app, "mods-install-manifest", "mods.readManifest", spec()) })
		},
	})
	ui.Dialog(m.WidgetsOpen, func(panel ui.Element) {
		panel.Label(func() string { return i18n.T("mods.widgetsDialog") }).Style(kit.Panel(app, 480))
		ui.Dynamic(func() { widgetsDialogContent(app, m) })
	})
}
