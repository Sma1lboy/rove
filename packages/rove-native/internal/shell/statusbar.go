package shell

import (
	"fmt"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func statusBar(app *state.App, c *ui.Context) {
	sz := kit.Type(app)
	late := ui.NewSignal(false)
	var cancel func()
	last := state.ConnStatus(-1)
	ui.WatchFunc(func() state.ConnStatus { return app.Conn.Get().Status }, func(status, _ state.ConnStatus) {
		if status == last {
			return
		}
		last = status
		if cancel != nil {
			cancel()
			cancel = nil
		}
		if status == state.Open {
			late.Set(false)
			return
		}
		grace := 8 * time.Second
		if status == state.Connecting {
			grace = 1500 * time.Millisecond
		}
		cancel = c.After(grace, func() {
			if app.Conn.Peek().Status == status && status != state.Open {
				late.Set(true)
			} else {
				late.Set(false)
			}
		})
	}, nil)
	show := func() bool {
		conn := app.Conn.Get()
		return late.Get() && conn.Status != state.Open
	}
	ui.Show(show, func() {
		ui.Row().Style(
			s.Width(s.Fill), s.Height(28), s.Padding(0, 12), s.Gap(8), s.Align(s.Center),
			s.BorderWidth(1, 0, 0, 0),
			s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Background(func() s.Color { return app.Palette.Get().Surface }),
		).Key("conn-status").Children(func() {
			retrying := func() bool { return app.Conn.Get().Status == state.Retrying }
			ui.Box().Style(
				s.Width(6), s.Height(6), s.Radius(3), s.NoShrink(true),
				s.Background(func() s.Color {
					p := app.Palette.Get()
					if retrying() {
						return p.Warning
					}
					return p.Subtle
				}),
			)
			ui.Text(func() string {
				conn := app.Conn.Get()
				switch conn.Status {
				case state.Retrying:
					return fmt.Sprintf(i18n.T("shell.statusRetrying"), conn.Failures)
				case state.SignedOut:
					return i18n.T("conn.signedOut")
				default:
					return i18n.T("shell.statusConnecting")
				}
			}).Style(
				s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			ui.Show(retrying, func() {
				hovered := ui.NewSignal(false)
				ui.Box().Style(s.Padding(2, 4), s.Radius(6), s.Cursor(s.CursorPointer)).
					OnHover(hovered.Set).OnClick(func() { app.Client.RetryNow() }).
					Key("conn-retry").Role(ui.RoleButton).
					Label(func() string { return i18n.T("shell.statusRetry") }).Children(func() {
					ui.Text(func() string { return i18n.T("shell.statusRetry") }).Style(
						s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
						s.Underline(func() bool { return hovered.Get() }),
						s.TextColor(func() s.Color {
							p := app.Palette.Get()
							return p.Accent.Mix(p.Ink, 0.15)
						}),
					)
				})
			}, func() {})
		})
	}, func() {})
}

func trimHost(host string) string {
	host = strings.TrimSpace(host)
	for _, suffix := range []string{".localdomain", ".local", ".lan", ".home"} {
		host = strings.TrimSuffix(host, suffix)
	}
	return host
}
