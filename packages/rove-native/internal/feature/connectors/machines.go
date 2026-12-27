package connectors

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func markLabel(mark string, probe *githubProbe) string {
	login := ""
	if probe != nil && probe.Status != nil && probe.Status.Account != nil {
		login = *probe.Status.Account
	}
	return fill(markKey(mark), "login", login)
}

func markColor(p theme.Palette, mark string) s.Color {
	switch mark {
	case markSame:
		return p.Success
	case markDifferent, markOutdated:
		return p.Warning
	case markSignedOut, markFailed, markDenied:
		return p.Error
	}
	return p.Muted
}

func (m *model) roveLogin() string {
	if st := m.Github.Peek().Probe.Status; st != nil && st.Account != nil {
		return *st.Account
	}
	return ""
}

func machinesCard(app *state.App, m *model, flash bool, example func()) ui.Element {
	v := m.Machines.Peek()
	gh := m.Github.Peek()
	rove := m.roveLogin()
	sz := kit.Type(app)
	return ui.Column().Style(
		s.Width(s.Fill), s.Radius(10),
		s.Background(func() s.Color {
			if flash {
				return app.Palette.Get().AccentSoft
			}
			return s.Transparent
		}),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Padding(0, 16, 8, 16), s.Align(s.Center), s.Justify(s.SpaceBetween)).Children(func() {
			ui.Text(func() string { return i18n.T("connectors.machines") }).Style(
				s.FontSize(sz.Meta), s.FontWeight(s.Medium),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
			if v.Refreshing {
				kit.Note(app, i18n.T("connectors.machinesChecking"))
			} else {
				kit.IconButton(app, kit.IconButtonProps{Key: "machines-refresh", Icon: "refresh", Label: func() string { return i18n.T("connectors.machinesRefresh") }, OnClick: m.loadMachines})
			}
		})
		ui.Column().Style(
			s.Width(s.Fill), s.Padding(0, 16), s.Radius(10),
			s.Background(func() s.Color { return app.Palette.Get().Surface }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		).Children(func() {
			var local *githubProbe
			if gh.Loaded {
				local = &gh.Probe
			}
			machineRowView(app, m, "", i18n.T("connectors.thisMachine"), local, "", rove, gh.Busy)
			for _, row := range v.Rows {
				var probe *githubProbe
				if p, ok := v.Probes[row.Alias]; ok {
					probe = &p
				}
				divider(app)
				machineRowView(app, m, row.Alias, machineName(row), probe, row.State, rove, v.Busy != "")
			}
		})
		ui.Column().Style(s.Width(s.Fill), s.Gap(8), s.Padding(8, 16, 0, 16), s.Align(s.Start)).Children(func() {
			kit.Fine(app, i18n.T("connectors.machinesHint"))
			if cmd, ok := m.reg.Command("machines.manage"); ok {
				kit.Link(app, "machines-manage", cmd.Title, func() { cmd.Run(app) })
			}
		})
		if len(v.Rows) == 0 {
			ui.Column().Style(s.Width(s.Fill), s.Padding(8, 0, 0, 0)).Children(example)
		}
	})
}

// machineRowView is one machine's GitHub line; alias "" is this machine.
func machineRowView(app *state.App, m *model, alias, name string, probe *githubProbe, machineState, rove string, busy bool) {
	sz := kit.Type(app)
	mark := markOf(probe, machineState, rove)
	var status *githubStatus
	if probe != nil {
		status = probe.Status
	}
	ui.Row().Style(s.Width(s.Fill), s.MinHeight(44), s.Padding(8, 0), s.Wrap(true), s.Gap(12), s.Align(s.Center)).Children(func() {
		ui.Text(name).Style(
			s.Width(128), s.NoShrink(true), s.FontSize(sz.Body), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		if mark == markLoading {
			ui.Box().Style(s.Width(144), s.NoShrink(true)).Children(func() { pendingBar(app, 64, 16) })
		} else {
			el := ui.Text(markLabel(mark, probe)).Style(
				s.Width(144), s.NoShrink(true), s.FontSize(sz.Meta), s.SingleLine(true),
				s.TextColor(func() s.Color { return markColor(app.Palette.Get(), mark) }),
			)
			if probe != nil && probe.Message != "" {
				el.Tooltip(func() string { return probe.Message })
			}
		}
		detail := ui.Text(githubDetailLine(status)).Style(
			s.Grow(1), s.MinWidth(224), s.FontSize(sz.Meta), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		if status != nil {
			var tips []string
			for _, tip := range []string{status.AuthDetail, status.SSH.Detail} {
				if tip != "" {
					tips = append(tips, tip)
				}
			}
			if len(tips) > 0 {
				detail.Tooltip(func() string { return strings.Join(tips, ", ") })
			}
		}
		if alias != "" && (mark == markDifferent || mark == markSignedOut) && !loginBusy(status) {
			disabled := func() bool { return busy }
			if rove != "" {
				kit.LinkOff(app, "machine-sync:"+alias, func() string { return i18n.T("connectors.githubUseRove") },
					disabled, func() { m.machineSync(alias) })
			}
			kit.LinkOff(app, "machine-login:"+alias, func() string { return i18n.T("connectors.githubLoginThere") },
				disabled, func() { m.machineLogin(alias) })
		}
		if status != nil && status.Login != nil {
			cancel := func() { m.machineCancel(alias) }
			if alias == "" {
				cancel = m.githubCancel
			}
			deviceFlow(app, m, "machine-login-flow:"+alias, status.Login, func() bool { return busy }, cancel)
		}
	})
}

func machineName(row machineRow) string {
	if row.HostLabel != "" {
		return row.HostLabel
	}
	return row.Alias
}
