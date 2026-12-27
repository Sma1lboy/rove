package shell

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const railButtonsWidth float32 = 3*28 + 2*2

func headerHeight(bar ui.TitleBar) float32 { return max(float32(44), bar.Height) }

func barLeft(bar ui.TitleBar) float32 {
	if bar.Height > 0 {
		return max(float32(72), bar.Left) + 8
	}
	return 8
}

func collapsedInset(bar ui.TitleBar) float32 { return barLeft(bar) + railButtonsWidth + 8 }

func sidebarStripHeight(bar ui.TitleBar) float32 {
	if bar.Height == 0 {
		return 36
	}
	return max(float32(36), bar.Bottom)
}

func foldButton(app *state.App) {
	kit.IconButton(app, kit.IconButtonProps{
		Key: "sidebar-collapse", Icon: "layout-sidebar",
		Label:   func() string { return i18n.T("shell.sidebarCollapse") },
		OnClick: func() { app.SidebarOpen.Set(false) },
	})
}

func unfoldButton(app *state.App) {
	kit.IconButton(app, kit.IconButtonProps{
		Key: "sidebar-expand", Icon: "layout-sidebar",
		Label:   func() string { return i18n.T("shell.sidebarExpand") },
		Dot:     func() bool { return waitingForPerson(app) },
		OnClick: func() { app.SidebarOpen.Set(true) },
	})
}

func historyButtons(app *state.App) {
	for _, b := range []struct {
		key, icon, label string
		dir              int
	}{
		{"nav-back", "chevron-left", "shell.navBack", -1},
		{"nav-forward", "chevron-right", "shell.navForward", 1},
	} {
		kit.IconButton(app, kit.IconButtonProps{
			Key: b.key, Icon: b.icon,
			Label:    func() string { return i18n.T(b.label) },
			Disabled: func() bool { return !historyCan(app, b.dir) },
			OnClick:  func() { historyGo(app, b.dir) },
		})
	}
}

func sidebarStrip(app *state.App, bar *ui.Signal[ui.TitleBar], width *ui.Signal[float32]) {
	ui.Show(func() bool { return bar.Get().Height > 0 }, func() {
		ui.Row().Style(
			s.Width(s.Fill), s.Align(s.Start), s.PaddingTop(8), s.PaddingRight(10), s.Gap(2), s.NoShrink(true),
			s.Height(func() float32 { return sidebarStripHeight(bar.Get()) }),
			s.PaddingLeft(func() float32 { return barLeft(bar.Get()) }),
		).DragWindow().Children(func() {
			foldButton(app)
			historyButtons(app)
			ui.Box().Style(s.Grow(1))
			refreshPill(app, func() bool {
				return width.Get()-barLeft(bar.Get())-railButtonsWidth-10 > 100
			})
		})
	}, func() {})
}

func collapsedHeader(app *state.App, bar *ui.Signal[ui.TitleBar]) {
	ui.Row().Style(
		s.Position(s.Absolute), s.Top(8), s.ZIndex(10), s.Gap(2), s.Radius(999),
		s.Left(func() float32 { return barLeft(bar.Get()) }),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).DragWindow().Children(func() {
		unfoldButton(app)
		historyButtons(app)
	})
}

// The folded list's left edge unfolds it, as rove-web's peek edge does on click.
func unfoldEdge(app *state.App, bar *ui.Signal[ui.TitleBar]) {
	label := func() string { return i18n.T("shell.sidebarExpand") }
	ui.Box().Style(
		s.Position(s.Absolute), s.Left(0), s.Bottom(0), s.Width(10), s.ZIndex(10), s.Cursor(s.CursorPointer),
		s.Top(func() float32 { return headerHeight(bar.Get()) }),
	).OnClick(func() { app.SidebarOpen.Set(true) }).Key("sidebar-edge").Role(ui.RoleButton).Label(label).Tooltip(label)
}

func waitingForPerson(app *state.App) bool {
	for _, task := range app.Tasks.Get() {
		status := task.RowStatus
		if status == nil {
			continue
		}
		if status.Kind == "needs-input" {
			return true
		}
		if status.Kind == "attention" && !(status.Reason == "rate_limited" && status.AutoResumes) {
			return true
		}
	}
	return false
}
