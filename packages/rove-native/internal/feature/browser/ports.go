package browser

import (
	"context"
	"fmt"
	"slices"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type pagePort struct {
	Port    int    `json:"port"`
	URL     string `json:"url"`
	Command string `json:"command"`
}

func (m *manager) refreshPorts(app *state.App, sess *sessionState, force bool) {
	if app == nil || sess == nil || sess.id == "" || sess.ports == nil {
		return
	}
	if !app.IsOpen() || app.RightPanel.Peek() != "browser" || app.Selected.Peek() != sess.id {
		return
	}
	if t := sess.activeTab(); t == nil || t.cur().URL != "" {
		return
	}
	if m.uiLoopActive() && !sess.portsBusy {
		if sess.portsTimer != nil {
			sess.portsTimer.Stop()
		}
		sess.portsTimer = time.AfterFunc(15*time.Second, func() {
			m.postUI(func() { m.refreshPorts(app, sess, true) })
		})
	}
	if sess.portsBusy {
		return
	}
	if !force && !sess.portsAt.IsZero() && time.Since(sess.portsAt) < 15*time.Second {
		return
	}
	sess.portsBusy = true
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		var reply struct {
			Ports []pagePort `json:"ports"`
		}
		err := app.Client.Request(ctx, "browser.ports", map[string]any{"taskId": sess.id}, &reply)
		m.postUI(func() {
			sess.portsBusy = false
			sess.portsAt = time.Now()
			if err == nil {
				ports := slices.Clone(reply.Ports)
				if ports == nil {
					ports = []pagePort{}
				}
				slices.SortFunc(ports, func(a, b pagePort) int { return a.Port - b.Port })
				sess.ports.Set(ports)
			}
		})
	}()
}

func portRows(app *state.App, m *manager, sess *sessionState, t *tabState) {
	if sess == nil || sess.ports == nil {
		return
	}
	ui.Column().Style(s.Width(s.Fill), s.MaxWidth(340), s.Gap(2)).Children(func() {
		ui.For(sess.ports, func(p pagePort) int { return p.Port }, func(port pagePort) {
			hovered := ui.NewSignal(false)
			row := ui.Box().Key("browser-port:" + fmt.Sprint(port.Port)).
				Label(func() string { return port.Command + " :" + fmt.Sprint(port.Port) }).
				Tooltip(func() string { return port.URL }).
				OnHover(hovered.Set).
				Focusable().Role(ui.RoleButton).
				OnClick(func() {
					if port.URL != "" {
						m.loadURL(t, port.URL)
					}
				}).
				OnKey(func(ev ui.KeyEvent) bool {
					if ev.Mods == 0 && (ev.Key == ui.KeyEnter || ev.Key == ui.KeySpace) {
						if port.URL != "" {
							m.loadURL(t, port.URL)
						}
						return true
					}
					return false
				})
			row.Style(
				s.Width(s.Fill), s.Padding(6, 10, 6, 10), s.Radius(6), s.Gap(8),
				s.Direction(s.Horizontal), s.Align(s.Center), s.Cursor(s.CursorPointer),
				s.Background(func() s.Color {
					if hovered.Get() {
						return app.Palette.Get().Hover
					}
					return s.Transparent
				}),
			).Children(func() {
				ui.Text(func() string { return port.Command }).Style(
					s.FontSize(kit.Type(app).Body), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				ui.Text(":"+fmt.Sprint(port.Port)).Style(
					s.Font(theme.MonoFont), s.FontSize(kit.Type(app).Mono), s.NoShrink(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
		})
	})
}
