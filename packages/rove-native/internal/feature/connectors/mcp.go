package connectors

import (
	"strconv"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func mcpBadge(status mcpStatus) string {
	if status.Running {
		return i18n.T("connectors.mcpListening")
	}
	if status.Enabled {
		return i18n.T("connectors.mcpStopped")
	}
	return i18n.T("connectors.mcpOff")
}

func mcpEndpoint(status mcpStatus) string {
	if status.EndpointURL != nil {
		return *status.EndpointURL
	}
	return "http://" + status.Host + ":" + strconv.Itoa(status.ConfiguredPort) + "/mcp"
}

func stdioCommand(status mcpStatus) string {
	if status.Mode == "full" {
		return "rove mcp"
	}
	return "rove mcp serve --mode " + status.Mode
}

func mcpCard(app *state.App, m *model, flash bool, example func()) ui.Element {
	v := m.MCP.Peek()
	badge := ""
	if v.Have {
		badge = mcpBadge(v.Status)
	}
	return card(app, flash, func() {
		cardHeadBadge(app, "plug-connected", i18n.T("connectors.mcpTitle"), badge, i18n.T("connectors.mcpNote"), func() {
			ui.Switch(m.MCPEnabled, "").Key("mcp-toggle").
				Label(func() string { return i18n.T("connectors.mcpToggle") }).
				Disabled(func() bool { return !m.MCP.Peek().Have || m.MCP.Peek().Busy })
		})
		if !v.Status.Enabled {
			example()
		}
		if !v.Have {
			pending(app, v.Err, "mcp-retry", m.loadMCP)
			return
		}
		mcpFacts(app, m, v)
		if last := v.Status.LastError; last != nil && *last != "" {
			kit.ErrorLine(app, *last)
		}
		if v.ConfirmRotate {
			confirmBlock(app, "mcp-rotate-confirm", i18n.T("connectors.mcpRotateBody"),
				i18n.T("connectors.mcpRotate"), v.Busy, m.mcpRotateToken,
				func() { m.updateMCP(func(s *mcpView) { s.ConfirmRotate = false }) })
		}
	})
}

func mcpFacts(app *state.App, m *model, v mcpView) {
	status := v.Status
	busy := func() bool { return v.Busy }
	code := func(text string) {
		kit.Code(app, text).Selectable().Style(s.MinWidth(0), s.Shrink(1))
	}
	link := func(key, label string, onClick func()) {
		kit.LinkOff(app, key, func() string { return i18n.T(label) }, busy, onClick)
	}
	kit.Facts(func() {
		kit.Fact(app, i18n.T("connectors.mcpMode"), func() {
			sel := ui.SelectNamed(m.MCPMode, []string{"full", "standard", "readonly"}, func(value string) string {
				switch value {
				case "full":
					return i18n.T("connectors.mcpModeFull")
				case "readonly":
					return i18n.T("connectors.mcpModeReadonly")
				}
				return i18n.T("connectors.mcpModeStandard")
			})
			sel.Key("mcp-mode").Label(func() string { return i18n.T("connectors.mcpMode") }).Style(kit.Select(app))
			sel.Disabled(busy)
		})
		cmd := stdioCommand(status)
		kit.Fact(app, i18n.T("connectors.mcpStdio"), func() {
			code(cmd)
			copyButton(m, "mcp-copy-stdio", "", func() string { return i18n.T("connectors.copy") }, nil, func() { m.copyText("mcp-copy-stdio", cmd) })
		})
		if status.Enabled {
			kit.Fact(app, i18n.T("connectors.mcpEndpoint"), func() {
				code(mcpEndpoint(status))
				if url := status.EndpointURL; url != nil && *url != "" {
					copyButton(m, "mcp-copy-endpoint", "", func() string { return i18n.T("connectors.copy") }, nil, func() { m.copyText("mcp-copy-endpoint", *url) })
				}
			})
			kit.Fact(app, i18n.T("connectors.mcpToken"), func() {
				if v.Token != "" {
					code(v.Token)
					link("mcp-hide-token", "connectors.mcpHideToken", m.mcpHideToken)
				} else {
					code(i18n.T("connectors.mcpTokenHidden"))
					link("mcp-show-token", "connectors.mcpShowToken", m.mcpFetchToken)
				}
				link("mcp-rotate", "connectors.mcpRotate", func() {
					m.updateMCP(func(s *mcpView) { s.ConfirmRotate = true })
				})
			})
		}
		kit.Fact(app, i18n.T("connectors.mcpSnippet"), func() {
			copyButton(m, "mcp-copy-config", "", func() string { return i18n.T("connectors.mcpCopyConfig") }, busy, m.mcpCopyConfig)
		})
	})
}
