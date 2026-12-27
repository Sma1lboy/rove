package connectors

import (
	"strconv"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func mcpBadge(status mcpStatus) (string, string) {
	if status.Running {
		return i18n.T("connectors.mcpListening"), "success"
	}
	if status.Enabled {
		return i18n.T("connectors.mcpStopped"), "warning"
	}
	return i18n.T("connectors.mcpOff"), "muted"
}

func mcpEndpoint(status mcpStatus) string {
	if status.EndpointURL != nil && *status.EndpointURL != "" {
		return *status.EndpointURL
	}
	host := status.Host
	if host == "" {
		host = "127.0.0.1"
	}
	port := status.ConfiguredPort
	if status.Port != nil {
		port = *status.Port
	}
	return "http://" + host + ":" + strconv.Itoa(port) + "/mcp"
}

func stdioCommand(status mcpStatus) string {
	if status.Mode == "full" {
		return "rove mcp"
	}
	return "rove mcp serve --mode " + status.Mode
}

func mcpCard(app *state.App, m *model, flash bool, example func()) ui.Element {
	v := m.MCP.Peek()
	return card(app, flash, func() {
		cardHead(app, "plug-connected", i18n.T("connectors.mcpTitle"), i18n.T("connectors.mcpNote"), func() {
			ui.Switch(m.MCPEnabled, "").Key("mcp-toggle").
				Label(func() string { return i18n.T("connectors.mcpToggle") }).
				Disabled(func() bool { return !m.MCP.Peek().Loaded || m.MCP.Peek().Busy })
		})
		if !v.Status.Enabled {
			example()
		}
		if v.Err != "" {
			ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
				kit.ErrorLine(app, v.Err)
				kit.Button(app, kit.ButtonProps{Key: "mcp-retry", Label: func() string { return i18n.T("connectors.retry") }, OnClick: m.loadMCP})
			})
		}
		if !v.Loaded && v.Err == "" {
			kit.Note(app, i18n.T("connectors.loading"))
		}
		if v.Loaded && v.Err == "" {
			status := v.Status
			badge, tone := mcpBadge(status)
			ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
				kit.Pill(app, badge, tone)
				if v.Busy {
					kit.Note(app, i18n.T("connectors.refreshing"))
				}
			})
			disabled := func() bool { return v.Busy }
			ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
				ui.Text(i18n.T("connectors.mcpMode")).Style(
					s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				sel := ui.SelectNamed(m.MCPMode, func() []string {
					return []string{"full", "standard", "readonly"}
				}, func(value string) string {
					switch value {
					case "full":
						return i18n.T("connectors.mcpModeFull")
					case "readonly":
						return i18n.T("connectors.mcpModeReadonly")
					}
					return i18n.T("connectors.mcpModeStandard")
				})
				sel.Key("mcp-mode").Label(func() string { return i18n.T("connectors.mcpMode") }).Style(kit.Select(app))
				sel.Disabled(disabled)
			})
			if status.Enabled {
				endpoint := mcpEndpoint(status)
				ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
					ui.Text(i18n.T("connectors.mcpEndpoint")).Style(
						s.Width(132), s.NoShrink(true), s.FontSize(kit.Type(app).Meta),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
					kit.Code(app, endpoint)
					copyButton(m, "mcp-copy-endpoint", i18n.T("connectors.copy"), endpoint)
				})
				token := v.Token
				shown := i18n.T("connectors.mcpTokenHidden")
				if token != "" {
					shown = token
				}
				ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
					ui.Text(i18n.T("connectors.mcpToken")).Style(
						s.Width(132), s.NoShrink(true), s.FontSize(kit.Type(app).Meta),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
					kit.Code(app, shown)
					if token != "" {
						kit.Button(app, kit.ButtonProps{Key: "mcp-hide-token", Label: func() string { return i18n.T("connectors.mcpHideToken") }, Disabled: disabled, OnClick: m.mcpHideToken})
					} else {
						kit.Button(app, kit.ButtonProps{Key: "mcp-show-token", Label: func() string { return i18n.T("connectors.mcpShowToken") }, Disabled: disabled, OnClick: m.mcpFetchToken})
					}
					kit.Button(app, kit.ButtonProps{Key: "mcp-rotate", Label: func() string { return i18n.T("connectors.mcpRotate") }, Tone: kit.DangerQuiet, Disabled: disabled, OnClick: func() {
						m.updateMCP(func(s *mcpView) { s.ConfirmRotate = true; s.Error = "" })
					}})
				})
				if v.ConfirmRotate {
					confirmBlock(app, "mcp-rotate-confirm", i18n.T("connectors.mcpRotateBody"),
						i18n.T("connectors.mcpRotate"), v.Busy, m.mcpRotateToken,
						func() { m.updateMCP(func(s *mcpView) { s.ConfirmRotate = false }) })
				}
			}
			cmd := stdioCommand(status)
			ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Text(i18n.T("connectors.mcpStdio")).Style(
					s.Width(132), s.NoShrink(true), s.FontSize(kit.Type(app).Meta),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				kit.Code(app, cmd)
				copyButton(m, "mcp-copy-stdio", i18n.T("connectors.copy"), cmd)
			})
			ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Text(i18n.T("connectors.mcpSnippet")).Style(
					s.Width(132), s.NoShrink(true), s.FontSize(kit.Type(app).Meta),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				kit.Button(app, kit.ButtonProps{Key: "mcp-copy-config", Label: func() string { return i18n.T("connectors.mcpCopyConfig") }, Disabled: disabled, OnClick: m.mcpCopyConfig})
			})
			if status.LastError != nil && *status.LastError != "" {
				kit.ErrorLine(app, *status.LastError)
			}
		}
		if v.Notice != "" {
			kit.SuccessLine(app, v.Notice)
		}
		if v.Error != "" {
			kit.ErrorLine(app, v.Error)
		}
	})
}
