import type { McpBindHost, McpMode, McpServerConfig } from "./types.ts"

export const DEFAULT_MCP_HOST: McpBindHost = "127.0.0.1"
export const DEFAULT_MCP_PORT = 7879
export const DEFAULT_MCP_MODE: McpMode = "standard"

export const DEFAULT_MCP_CONFIG: McpServerConfig = {
  enabled: false,
  host: DEFAULT_MCP_HOST,
  port: DEFAULT_MCP_PORT,
  mode: DEFAULT_MCP_MODE,
}

export interface ParsedMcpConfig {
  readonly config: McpServerConfig
  readonly warnings: readonly string[]
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

export function validateMcpBindHost(raw: unknown): McpBindHost | null {
  if (raw === "127.0.0.1" || raw === "::1") return raw
  return null
}

export function validateMcpMode(raw: unknown): McpMode | null {
  if (raw === "readonly" || raw === "standard" || raw === "full") return raw
  return null
}

export function mcpEndpointUrl(host: McpBindHost, port: number): string {
  const formattedHost = host.includes(":") ? `[${host}]` : host
  return `http://${formattedHost}:${port}/mcp`
}

export function parseMcpConfig(raw: unknown): ParsedMcpConfig {
  if (raw === undefined || raw === null) {
    return { config: DEFAULT_MCP_CONFIG, warnings: [] }
  }
  const warnings: string[] = []
  if (!isPlainObject(raw)) {
    warnings.push("mcp config must be an object; ignoring invalid value")
    return { config: DEFAULT_MCP_CONFIG, warnings }
  }

  let enabled = false
  if (raw.enabled !== undefined) {
    if (typeof raw.enabled === "boolean") enabled = raw.enabled
    else warnings.push("mcp.enabled must be a boolean; defaulting to false")
  }

  let host: McpBindHost = DEFAULT_MCP_HOST
  if (raw.host !== undefined) {
    const valid = validateMcpBindHost(raw.host)
    if (valid) host = valid
    else warnings.push(`mcp.host must be "127.0.0.1" or "::1"; defaulting to ${DEFAULT_MCP_HOST}`)
  }

  let port = DEFAULT_MCP_PORT
  if (raw.port !== undefined) {
    if (typeof raw.port === "number" && Number.isInteger(raw.port) && raw.port >= 0 && raw.port <= 65535) {
      port = raw.port
    } else {
      warnings.push(`mcp.port must be an integer 0..65535; defaulting to ${DEFAULT_MCP_PORT}`)
    }
  }

  let mode: McpMode = DEFAULT_MCP_MODE
  if (raw.mode !== undefined) {
    const valid = validateMcpMode(raw.mode)
    if (valid) mode = valid
    else warnings.push(`mcp.mode must be "readonly", "standard", or "full"; defaulting to ${DEFAULT_MCP_MODE}`)
  }

  return { config: { enabled, host, port, mode }, warnings }
}
