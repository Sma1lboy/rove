package workspace

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func (m *Model) dialogs(app *state.App) {
	kit.Dialog(m.RenameOpen, func(panel ui.Element) {
		panel.Style(kit.Panel(app, 360))
		ui.Text(func() string { return m.RenameTitle.Get() }).Style(
			s.FontSize(kit.Type(app).Title), s.FontWeight(s.Medium), s.TextColor(s.Palette.Text),
		)
		inp := ui.TextInput(m.RenameText).
			Placeholder(func() string { return i18n.T("workspace.renamePlaceholder") }).
			OnSubmit(m.submitRename)
		inp.Key("workspace-rename-input").
			Label(func() string { return m.RenameTitle.Get() }).
			Style(
				s.Width(300), s.FontSize(kit.Type(app).Body), s.Padding(6, 8), s.Radius(8),
				s.BorderWidth(1), s.BorderColor(s.Palette.Border),
				s.Background(s.Palette.Background), s.TextColor(s.Palette.Text),
			)
		inp.Focus()
		ui.Show(func() bool { return m.RenameErr.Get() != "" }, func() {
			ui.Text(func() string { return m.RenameErr.Get() }).Style(
				s.FontSize(kit.Type(app).Meta), s.TextColor(s.Palette.Danger),
			)
		}, func() {})
		ui.Row().Style(s.Gap(8), s.Justify(s.End)).Children(func() {
			kit.Button(app, kit.ButtonProps{Key: "workspace-rename-cancel", Label: func() string { return i18n.T("workspace.cancel") }, OnClick: func() {
				m.RenameOpen.Set(false)
				m.RenameErr.Set("")
			}})
			kit.Button(app, kit.ButtonProps{Key: "workspace-rename-save", Tone: kit.Primary, Label: func() string { return i18n.T("workspace.save") }, OnClick: m.submitRename})
		})
	})
	kit.Confirm(app, kit.ConfirmProps{
		Key: "workspace-confirm", Open: m.ConfirmOpen, Title: m.ConfirmTitle.Get, Body: m.ConfirmBody.Get, Action: m.ConfirmLabel.Get,
		Danger: true, OnConfirm: m.confirm,
	})
}
