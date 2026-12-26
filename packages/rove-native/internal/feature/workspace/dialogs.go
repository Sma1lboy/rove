package workspace

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

func (m *Model) dialogs(app *state.App) {
	ui.Dialog(m.RenameOpen, func(panel ui.Element) {
		ui.Text(func() string { return m.RenameTitle.Get() }).Style(
			s.FontSize(typeScale(app).Title), s.FontWeight(s.Medium), s.TextColor(s.Palette.Text),
		)
		inp := ui.TextInput(m.RenameText).
			Placeholder(func() string { return i18n.T("workspace.renamePlaceholder") }).
			OnSubmit(m.submitRename)
		inp.Key("workspace-rename-input").
			Label(func() string { return m.RenameTitle.Get() }).
			Style(
				s.Width(300), s.FontSize(typeScale(app).Body), s.Padding(6, 8), s.Radius(8),
				s.BorderWidth(1), s.BorderColor(s.Palette.Border),
				s.Background(s.Palette.Background), s.TextColor(s.Palette.Text),
			)
		inp.Focus()
		ui.Show(func() bool { return m.RenameErr.Get() != "" }, func() {
			ui.Text(func() string { return m.RenameErr.Get() }).Style(
				s.FontSize(typeScale(app).Meta), s.TextColor(s.Palette.Danger),
			)
		}, func() {})
		ui.Row().Style(s.Gap(8), s.Justify(s.End)).Children(func() {
			ui.Button(func() string { return i18n.T("workspace.cancel") }).Key("workspace-rename-cancel").OnClick(func() {
				m.RenameOpen.Set(false)
				m.RenameErr.Set("")
			}).Style(s.FontSize(typeScale(app).Meta))
			ui.PrimaryButton(func() string { return i18n.T("workspace.save") }).Key("workspace-rename-save").OnClick(m.submitRename).
				Style(s.FontSize(typeScale(app).Meta))
		})
	})
	ui.Dialog(m.ConfirmOpen, func(panel ui.Element) {
		title := m.ConfirmTitle.Peek()
		panel.Role(ui.RoleAlertDialog).Label(title)
		ui.Text(title).Style(s.FontSize(typeScale(app).Title), s.FontWeight(s.Bold), s.TextColor(s.Palette.Text))
		ui.Text(m.ConfirmBody.Peek()).Style(s.FontSize(typeScale(app).Meta), s.TextColor(s.Palette.TextMuted))
		ui.Row().Style(s.Gap(8), s.Justify(s.End)).Children(func() {
			ui.Button(i18n.Peek("workspace.cancel")).Key("workspace-confirm-cancel").OnClick(func() {
				m.ConfirmOpen.Set(false)
			}).Style(s.FontSize(typeScale(app).Meta))
			ui.PrimaryButton(m.ConfirmLabel.Peek()).Key("workspace-confirm-ok").OnClick(func() {
				m.ConfirmOpen.Set(false)
				m.confirm()
			}).Style(s.FontSize(typeScale(app).Meta)).Focus()
		})
	})
}

func (m *Model) toastOverlay(app *state.App) {
	ui.Show(func() bool { return m.Toast.Get() != "" }, func() {
		ui.Row().Style(
			s.Position(s.Absolute), s.Left(0), s.Right(0), s.Bottom(16),
			s.Justify(s.Center),
		).Children(func() {
			ui.Row().Style(
				s.MaxWidth(560), s.Padding(8, 12), s.Gap(10), s.Align(s.Center), s.Radius(10),
				s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Error }),
				s.Background(func() s.Color { return app.Palette.Get().Menu }),
			).Children(func() {
				ui.Text(func() string { return m.Toast.Get() }).Style(
					s.FontSize(typeScale(app).Meta), s.Grow(1),
					s.TextColor(func() s.Color { return app.Palette.Get().Error }),
				)
				ui.Box().Key("workspace-toast-close").
					Label(func() string { return i18n.T("workspace.toastClose") }).
					OnClick(func() { m.Toast.Set("") }).
					Style(
						s.Width(18), s.Height(18), s.Radius(4), s.Align(s.Center), s.Justify(s.Center),
						s.Cursor(s.CursorPointer), s.NoShrink(true),
						s.Background(s.Transparent),
						s.Hover(s.Background(s.Palette.SurfaceHover)),
					).Children(func() {
					icons.Icon("close").Style(
						s.Width(10), s.Height(10),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
			})
		})
	}, func() {})
}
