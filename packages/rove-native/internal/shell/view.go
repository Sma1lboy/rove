package shell

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func View(app *state.App, reg *feature.Registry) func() {
	return func() {
		c := ui.Current()
		app.Attach(c)
		watchTheme(app, c)
		ui.Column().Style(
			s.Width(s.Fill), s.Height(s.Fill),
			s.Direction(s.Horizontal),
			s.Background(s.Palette.Background),
		).Children(func() {
			sidebar(app, reg)
			mainPane(app, reg)
		})
		app.Start()
	}
}

func watchTheme(app *state.App, c *ui.Context) {
	var (
		lastPal  *theme.Palettes
		lastMode string
	)
	apply := func() {
		pals := app.Palettes.Peek()
		mode := app.Prefs.Peek().ThemeMode
		if mode == "" {
			mode = "auto"
		}
		palChanged := lastPal == nil || *lastPal != pals
		modeChanged := mode != lastMode
		active := theme.Active(pals, mode, c.Theme().Dark)
		if mode == "auto" {
			if palChanged || modeChanged {
				c.SetThemes(theme.MyGoTheme(pals.Light), theme.MyGoTheme(pals.Dark))
			}
		} else if palChanged || modeChanged {
			c.SetTheme(theme.MyGoTheme(active))
		}
		stored := pals
		lastPal = &stored
		lastMode = mode
		app.Palette.Set(active)
	}
	ui.WatchFunc(func() struct{} {
		app.Palettes.Get()
		mode := app.Prefs.Get().ThemeMode
		if mode == "" || mode == "auto" {
			_ = c.Theme().Dark
		}
		return struct{}{}
	}, func(struct{}, struct{}) { apply() }, nil)
}

func sidebar(app *state.App, reg *feature.Registry) {
	ui.Column().Style(
		s.Width(280), s.Height(s.Fill), s.NoShrink(true),
		s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
		s.BorderWidth(0, 1, 0, 0),
		s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		ui.Row().Style(s.Height(44), s.Width(s.Fill), s.Padding(0, 16), s.Align(s.Center), s.Gap(8)).Children(func() {
			ui.Text(func() string {
				c := app.Conn.Get()
				if c.Hello != nil && c.Hello.Name != "" {
					return c.Hello.Name
				}
				if c.Hello != nil && c.Hello.Host != "" {
					return c.Hello.Host
				}
				return i18n.T("app.name")
			}).Style(
				s.Font("monospace"), s.FontSize(13), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
		ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			for _, slot := range reg.Sidebar() {
				slot.View(app)
			}
		})
		footer(app)
	})
}

func footer(app *state.App) {
	ui.Row().Style(
		s.Height(36), s.Width(s.Fill), s.Padding(0, 16), s.Align(s.Center), s.Gap(8),
		s.BorderWidth(1, 0, 0, 0), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		ui.Box().Style(
			s.Width(8), s.Height(8), s.Radius(4),
			s.Background(func() s.Color {
				p := app.Palette.Get()
				switch app.Conn.Get().Status {
				case state.Open:
					return p.Success
				case state.Retrying:
					return p.Warning
				case state.SignedOut:
					return p.Error
				default:
					return p.Muted
				}
			}),
		)
		ui.Text(func() string { return connLabel(app.Conn.Get()) }).Style(
			s.FontSize(12), s.Grow(1), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	})
}

func connLabel(c state.Conn) string {
	switch c.Status {
	case state.Open:
		return i18n.T("conn.open")
	case state.Retrying:
		return i18n.T("conn.retrying")
	case state.SignedOut:
		return i18n.T("conn.signedOut")
	default:
		return i18n.T("conn.connecting")
	}
}

func mainPane(app *state.App, reg *feature.Registry) {
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Background(s.Palette.Background),
	).Children(func() {
		for _, mv := range reg.Main() {
			m := mv
			ui.Show(func() bool { return reg.ActiveMain(app) == m.ID }, func() {
				m.View(app)
			}, func() {})
		}
	})
}
