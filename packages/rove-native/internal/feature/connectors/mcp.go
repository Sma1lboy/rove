package connectors

import (
	"strconv"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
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

func mcpCard(app *state.App, m *model, flash bool) ui.Element {
	v := m.MCP.Peek()
	return card(app, flash, func() {
		cardHead(app, "plug-connected", i18n.T("connectors.mcpTitle"), i18n.T("connectors.mcpNote"))
		if v.Err != "" {
			ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
				errorLine(app, v.Err)
				secondaryButton(app, "mcp-retry", func() string { return i18n.T("connectors.retry") }, nil, m.loadMCP)
			})
		}
		if !v.Loaded && v.Err == "" {
			noteText(app, i18n.T("connectors.loading"))
		}
		if v.Loaded && v.Err == "" {
			status := v.Status
			badge, tone := mcpBadge(status)
			ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
				statePill(app, badge, tone)
				if v.Busy {
					noteText(app, i18n.T("connectors.refreshing"))
				}
			})
			disabled := func() bool { return v.Busy }
			ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
				if status.Enabled {
					secondaryButton(app, "mcp-toggle", func() string { return i18n.T("connectors.mcpDisable") }, disabled, func() {
						m.mcpConfigure(map[string]any{"enabled": false})
					})
				} else {
					primaryButton(app, "mcp-toggle", func() string { return i18n.T("connectors.mcpToggle") }, disabled, func() {
						m.mcpConfigure(map[string]any{"enabled": true})
					})
				}
			})
			ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
				ui.Text(i18n.T("connectors.mcpMode")).Style(
					s.FontSize(typeScale(app).Meta), s.FontWeight(s.Medium),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				ui.Row().Style(s.Wrap(true), s.Gap(6), s.Align(s.Center)).Children(func() {
					modes := []struct {
						id  string
						key string
					}{
						{"readonly", "connectors.mcpModeReadonly"},
						{"standard", "connectors.mcpModeStandard"},
						{"full", "connectors.mcpModeFull"},
					}
					for _, mode := range modes {
						item := mode
						choiceButton(app, "mcp-mode:"+item.id, i18n.T(item.key), status.Mode == item.id, v.Busy, func() {
							m.mcpConfigure(map[string]any{"mode": item.id})
						})
					}
				})
			})
			if status.Enabled {
				endpoint := mcpEndpoint(status)
				ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
					ui.Text(i18n.T("connectors.mcpEndpoint")).Style(
						s.Width(132), s.NoShrink(true), s.FontSize(typeScale(app).Meta),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
					monoText(app, endpoint)
					copyButton(m, "mcp-copy-endpoint", i18n.T("connectors.copy"), endpoint)
				})
				token := v.Token
				shown := i18n.T("connectors.mcpTokenHidden")
				if token != "" {
					shown = token
				}
				ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
					ui.Text(i18n.T("connectors.mcpToken")).Style(
						s.Width(132), s.NoShrink(true), s.FontSize(typeScale(app).Meta),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
					monoText(app, shown)
					if token != "" {
						secondaryButton(app, "mcp-hide-token", func() string { return i18n.T("connectors.mcpHideToken") }, disabled, m.mcpHideToken)
					} else {
						secondaryButton(app, "mcp-show-token", func() string { return i18n.T("connectors.mcpShowToken") }, disabled, m.mcpFetchToken)
					}
					dangerButton(app, "mcp-rotate", func() string { return i18n.T("connectors.mcpRotate") }, disabled, func() {
						m.updateMCP(func(s *mcpView) { s.ConfirmRotate = true; s.Error = "" })
					})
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
					s.Width(132), s.NoShrink(true), s.FontSize(typeScale(app).Meta),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				monoText(app, cmd)
				copyButton(m, "mcp-copy-stdio", i18n.T("connectors.copy"), cmd)
			})
			ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Text(i18n.T("connectors.mcpSnippet")).Style(
					s.Width(132), s.NoShrink(true), s.FontSize(typeScale(app).Meta),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				secondaryButton(app, "mcp-copy-config", func() string { return i18n.T("connectors.mcpCopyConfig") }, disabled, m.mcpCopyConfig)
			})
			if status.LastError != nil && *status.LastError != "" {
				errorLine(app, *status.LastError)
			}
		}
		if v.Notice != "" {
			successLine(app, v.Notice)
		}
		if v.Error != "" {
			errorLine(app, v.Error)
		}
	})
}
