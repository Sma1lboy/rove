import { DEFAULT_MCP_CONFIG, validateMcpBindHost, validateMcpMode } from "../../../mcp/config.ts"
import type { McpConfigurePatch, McpServerStatus } from "../../../mcp/types.ts"
import { optionalBoolean, optionalNumber, optionalString } from "../handler-validators.ts"
import type { DaemonRequestHandler } from "../handlers.ts"

function disabledStatus(): McpServerStatus {
  return {
    enabled: false,
    running: false,
    host: DEFAULT_MCP_CONFIG.host,
    configuredPort: DEFAULT_MCP_CONFIG.port,
    port: null,
    endpointUrl: null,
    mode: DEFAULT_MCP_CONFIG.mode,
    tokenConfigured: false,
    lastError: null,
  }
}

export const MCP_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "mcp.status",
    handle(_payload, ctx) {
      return ctx.mcp ? ctx.mcp.status() : disabledStatus()
    },
  },
  {
    name: "mcp.reload",
    async handle(_payload, ctx) {
      return ctx.mcp ? await ctx.mcp.reload() : disabledStatus()
    },
  },
  {
    name: "mcp.configure",
    async handle(payload, ctx) {
      if (!ctx.runtime.patchMcpConfig) {
        throw new Error("this daemon cannot update MCP configuration")
      }
      const enabled = optionalBoolean(payload, "enabled")
      const rawHost = optionalString(payload, "host")
      const rawPort = optionalNumber(payload, "port")
      const rawMode = optionalString(payload, "mode")

      const patch: {
        enabled?: boolean
        host?: "127.0.0.1" | "::1"
        port?: number
        mode?: "readonly" | "standard" | "full"
      } = {}
      if (enabled !== undefined) patch.enabled = enabled
      if (rawHost !== undefined) {
        const host = validateMcpBindHost(rawHost)
        if (!host) throw new Error(`BAD_ARGS: host must be "127.0.0.1" or "::1", got "${rawHost}"`)
        patch.host = host
      }
      if (rawPort !== undefined) {
        if (!Number.isInteger(rawPort) || rawPort < 0 || rawPort > 65535) {
          throw new Error(`BAD_ARGS: port must be an integer 0..65535, got "${rawPort}"`)
        }
        patch.port = rawPort
      }
      if (rawMode !== undefined) {
        const mode = validateMcpMode(rawMode)
        if (!mode) throw new Error(`BAD_ARGS: mode must be "readonly", "standard", or "full", got "${rawMode}"`)
        patch.mode = mode
      }
      ctx.runtime.patchMcpConfig(patch as McpConfigurePatch)
      return ctx.mcp ? await ctx.mcp.reload() : disabledStatus()
    },
  },
  {
    name: "mcp.token",
    handle(_payload, ctx) {
      if (!ctx.mcp) throw new Error("MCP server controller is unavailable")
      return ctx.mcp.tokenInfo(false)
    },
  },
  {
    name: "mcp.rotateToken",
    handle(_payload, ctx) {
      if (!ctx.mcp) throw new Error("MCP server controller is unavailable")
      return ctx.mcp.tokenInfo(true)
    },
  },
]
