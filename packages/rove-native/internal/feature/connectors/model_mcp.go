package connectors

import (
	"encoding/json"
	"time"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

func (m *model) loadMCP() {
	m.schedule("mcp", func() {
		var status mcpStatus
		err := m.call("mcp.status", map[string]any{}, &status, 15*time.Second)
		m.ui(func() {
			m.updateMCP(func(v *mcpView) {
				v.Loaded = true
				if err != nil {
					v.Err = kit.ErrorText(err)
				} else {
					v.Err = ""
					v.Status = status
				}
			})
			m.syncMCPControls()
		})
	})
}

func (m *model) updateMCP(fn func(*mcpView)) {
	v := m.MCP.Peek()
	fn(&v)
	m.MCP.Set(v)
}

func (m *model) mcpConfigure(patch map[string]any) {
	if m.MCP.Peek().Busy {
		return
	}
	m.updateMCP(func(v *mcpView) { v.Busy = true; v.Error = ""; v.Notice = "" })
	go func() {
		var status mcpStatus
		err := m.call("mcp.configure", patch, &status, 20*time.Second)
		m.ui(func() {
			m.updateMCP(func(v *mcpView) {
				v.Busy = false
				if err != nil {
					v.Error = kit.ErrorText(err)
					return
				}
				v.Error = ""
				v.Status = status
				if !status.Enabled {
					v.Token = ""
				}
			})
			m.syncMCPControls()
		})
	}()
}

func (m *model) mcpFetchToken() {
	if m.MCP.Peek().Busy {
		return
	}
	m.updateMCP(func(v *mcpView) { v.Busy = true; v.Error = "" })
	go func() {
		var reply mcpTokenReply
		err := m.call("mcp.token", map[string]any{}, &reply, 20*time.Second)
		m.ui(func() {
			m.updateMCP(func(v *mcpView) {
				v.Busy = false
				if err != nil {
					v.Error = kit.ErrorText(err)
					return
				}
				v.Error = ""
				v.Token = reply.Token
			})
		})
	}()
}

func (m *model) mcpHideToken() {
	m.updateMCP(func(v *mcpView) { v.Token = "" })
}

func (m *model) mcpRotateToken() {
	if m.MCP.Peek().Busy {
		return
	}
	m.updateMCP(func(v *mcpView) { v.Busy = true; v.Error = ""; v.ConfirmRotate = false })
	go func() {
		var reply mcpTokenReply
		err := m.call("mcp.rotateToken", map[string]any{}, &reply, 20*time.Second)
		m.ui(func() {
			m.updateMCP(func(v *mcpView) {
				v.Busy = false
				if err != nil {
					v.Error = kit.ErrorText(err)
					return
				}
				v.Error = ""
				v.Token = reply.Token
				v.Notice = i18n.Peek("connectors.mcpRotated")
			})
		})
	}()
}

func (m *model) syncMCPControls() {
	status := m.MCP.Peek().Status
	if m.MCPEnabled.Peek() != status.Enabled {
		m.MCPEnabled.Set(status.Enabled)
	}
	mode := status.Mode
	if mode == "" {
		mode = "standard"
	}
	if m.MCPMode.Peek() != mode {
		m.MCPMode.Set(mode)
	}
}

func (m *model) mcpCopyConfig() {
	status := m.MCP.Peek().Status
	if status.Enabled && m.MCP.Peek().Token == "" {
		if m.MCP.Peek().Busy {
			return
		}
		m.updateMCP(func(v *mcpView) { v.Busy = true; v.Error = "" })
		go func() {
			var reply mcpTokenReply
			err := m.call("mcp.token", map[string]any{}, &reply, 20*time.Second)
			m.ui(func() {
				m.updateMCP(func(v *mcpView) {
					v.Busy = false
					if err != nil {
						v.Error = kit.ErrorText(err)
						return
					}
					v.Token = reply.Token
				})
				if err == nil {
					m.copyText(mcpConfigJSON(status, reply.Token))
				}
			})
		}()
		return
	}
	m.copyText(mcpConfigJSON(status, m.MCP.Peek().Token))
}

func mcpConfigJSON(status mcpStatus, token string) string {
	if status.Enabled && status.EndpointURL != nil && *status.EndpointURL != "" {
		if token == "" {
			token = "<YOUR_ROVE_MCP_TOKEN>"
		}
		payload := map[string]any{
			"mcpServers": map[string]any{
				"rove": map[string]any{
					"type": "http",
					"url":  *status.EndpointURL,
					"headers": map[string]any{
						"Authorization": "Bearer " + token,
					},
				},
			},
		}
		raw, _ := json.MarshalIndent(payload, "", "  ")
		return string(raw)
	}
	args := []string{"mcp"}
	if status.Mode != "full" {
		args = []string{"mcp", "serve", "--mode", status.Mode}
	}
	payload := map[string]any{
		"mcpServers": map[string]any{
			"rove": map[string]any{"command": "rove", "args": args},
		},
	}
	raw, _ := json.MarshalIndent(payload, "", "  ")
	return string(raw)
}
