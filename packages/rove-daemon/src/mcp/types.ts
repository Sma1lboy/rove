export type McpBindHost = "127.0.0.1" | "::1"

export type McpMode = "readonly" | "standard" | "full"

export const MCP_MODES: readonly McpMode[] = ["readonly", "standard", "full"] as const

export interface McpServerConfig {
  readonly enabled: boolean
  readonly host: McpBindHost
  readonly port: number
  readonly mode: McpMode
}

export interface McpServerStatus {
  readonly enabled: boolean
  readonly running: boolean
  readonly host: McpBindHost
  readonly configuredPort: number
  readonly port: number | null
  readonly endpointUrl: string | null
  readonly mode: McpMode
  readonly tokenConfigured: boolean
  readonly lastError: string | null
}

export interface McpTokenInfo {
  readonly token: string
  readonly endpointUrl: string
  readonly host: McpBindHost
  readonly port: number
  readonly mode: McpMode
  readonly enabled: boolean
  readonly running: boolean
}

export interface McpConfigurePatch {
  readonly enabled?: boolean
  readonly host?: McpBindHost
  readonly port?: number
  readonly mode?: McpMode
}
