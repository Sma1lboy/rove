package files

import (
	"fmt"
	"slices"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const portsEvery = 15 * time.Second

type pagePort struct {
	Port    int    `json:"port"`
	URL     string `json:"url"`
	Command string `json:"command"`
}

func (m *Model) filesTick(sess *session) {
	m.resumeSearch(sess)
	m.refreshSearch(sess, false)
	m.loadPorts(sess)
}

func (m *Model) loadPorts(sess *session) {
	if sess.find.portsBusy || time.Since(sess.find.portsAt) < portsEvery {
		return
	}
	sess.find.portsBusy = true
	id := sess.id
	var reply struct {
		Ports []pagePort `json:"ports"`
	}
	m.async(func() error {
		return m.do("browser.ports", map[string]any{"taskId": id}, &reply)
	}, func(err error) {
		sess.find.portsBusy = false
		sess.find.portsAt = time.Now()
		if err == nil && !slices.Equal(sess.find.ports, reply.Ports) {
			sess.find.ports = reply.Ports
			m.bump(sess)
		}
	})
}

func portsStrip(app *state.App, sess *session) {
	sz := kit.Type(app)
	ui.DynamicOn(func() string {
		sess.rev.Get()
		return fmt.Sprint(sess.find.ports)
	}, func(string) {
		if len(sess.find.ports) == 0 {
			return
		}
		ui.Column().Style(s.Width(s.Fill), s.Padding(0, 0, 8, 0), s.NoShrink(true)).Children(func() {
			for _, p := range sess.find.ports {
				label := func() string { return fmt.Sprintf(i18n.T("files.openPort"), p.Port) }
				hoverRow(app, nil).
					Style(s.Height(28), s.Gap(8), s.Padding(0, 7, 0, 6)).
					Key(fmt.Sprintf("files-port:%d", p.Port)).
					Role(ui.RoleButton).
					Label(label).
					Tooltip(p.URL).
					OnClick(func() { ui.Current().OpenURL(p.URL) }).
					Children(func() {
						icons.Icon("world").Style(s.Width(14), s.Height(14), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
						ui.Text(label).Style(
							s.FontSize(sz.Meta), s.NoShrink(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						)
						ui.Text(p.Command).Style(
							s.FontSize(sz.Meta), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
						)
					})
			}
		})
	})
}
