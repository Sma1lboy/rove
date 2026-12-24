import { parseMcpConfig } from "@sma1lboy/rove-daemon/mcp/config.ts"
import type { McpConfigurePatch, McpServerConfig } from "@sma1lboy/rove-daemon/mcp/types.ts"
import { loadStateFile, updateStateFile } from "../store.ts"

export const MCP_STATE_KEY = "mcp"

export function readRawMcpConfig(): unknown {
  return loadStateFile()[MCP_STATE_KEY]
}

export function loadMcpConfig(): McpServerConfig {
  return parseMcpConfig(readRawMcpConfig()).config
}

export function updateMcpConfig(mutate: (current: McpServerConfig) => McpServerConfig): McpServerConfig {
  let saved: McpServerConfig = loadMcpConfig()
  updateStateFile((state) => {
    const current = parseMcpConfig(state[MCP_STATE_KEY]).config
    saved = mutate(current)
    state[MCP_STATE_KEY] = saved
    return undefined
  })
  return saved
}

export function patchMcpConfig(patch: McpConfigurePatch): McpServerConfig {
  return updateMcpConfig((current) => ({
    ...current,
    ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
    ...(patch.host !== undefined ? { host: patch.host } : {}),
    ...(patch.port !== undefined ? { port: patch.port } : {}),
    ...(patch.mode !== undefined ? { mode: patch.mode } : {}),
  }))
}
