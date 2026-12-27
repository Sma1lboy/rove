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
					v.Have = true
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

func (m *model) mcpRequest(op string, args map[string]any, out any, done func(err error)) {
	if m.MCP.Peek().Busy {
		return
	}
	m.updateMCP(func(v *mcpView) { v.Busy = true })
	go func() {
		err := m.call(op, args, out, 20*time.Second)
		m.ui(func() {
			m.updateMCP(func(v *mcpView) { v.Busy = false })
			if err != nil {
				kit.ToastError(m.ctx, err)
			}
			done(err)
		})
	}()
}

func (m *model) mcpConfigure(patch map[string]any) {
	var status mcpStatus
	m.mcpRequest("mcp.configure", patch, &status, func(err error) {
		if err == nil {
			m.updateMCP(func(v *mcpView) {
				v.Status = status
				if !status.Enabled {
					v.Token = ""
				}
			})
		}
		m.syncMCPControls()
	})
}

func (m *model) mcpFetchToken() {
	var reply mcpTokenReply
	m.mcpRequest("mcp.token", map[string]any{}, &reply, func(err error) {
		if err == nil {
			m.updateMCP(func(v *mcpView) { v.Token = reply.Token })
		}
	})
}

func (m *model) mcpHideToken() {
	m.updateMCP(func(v *mcpView) { v.Token = "" })
}

func (m *model) mcpRotateToken() {
	var reply mcpTokenReply
	m.mcpRequest("mcp.rotateToken", map[string]any{}, &reply, func(err error) {
		if err == nil {
			m.updateMCP(func(v *mcpView) { v.Token = reply.Token; v.ConfirmRotate = false })
			kit.Toast(m.ctx, "", i18n.Peek("connectors.mcpRotated"))
		}
	})
}

func (m *model) leaveCards() {
	m.updateChats(func(v *chatView) { v.DisconnectID = ""; v.Notice = "" })
	m.updateE2B(func(v *e2bView) { v.Confirming = false; v.Error = "" })
	m.updateMCP(func(v *mcpView) { v.Token = ""; v.ConfirmRotate = false })
	m.inboxCancelConfirm()
	m.closeChatEdit()
	m.ChatToneDraft.Set("")
	m.BotConfirm.Set(nil)
	m.HandOpen.Set(false)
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
	v := m.MCP.Peek()
	status := v.Status
	if !status.Enabled || v.Token != "" {
		m.copyText("mcp-copy-config", mcpConfigJSON(status, v.Token))
		return
	}
	var reply mcpTokenReply
	m.mcpRequest("mcp.token", map[string]any{}, &reply, func(err error) {
		if err == nil {
			m.updateMCP(func(v *mcpView) { v.Token = reply.Token })
		}
		m.copyText("mcp-copy-config", mcpConfigJSON(status, reply.Token))
	})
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
