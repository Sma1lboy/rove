import { DEFAULT_MCP_CONFIG, mcpEndpointUrl, parseMcpConfig } from "./config.ts"
import { type McpHttpPayloadHandler, type McpHttpServerHandle, startMcpHttpServer } from "./server.ts"
import { loadOrCreateMcpToken, readMcpToken } from "./token.ts"
import type { McpServerConfig, McpServerStatus, McpTokenInfo } from "./types.ts"

export interface McpServerControllerOptions {
  readonly loadConfig: () => unknown
  readonly handlePayload?: McpHttpPayloadHandler
  readonly homeDir?: string
  readonly log?: (line: string) => void
  readonly logError?: (err: unknown) => void
  readonly onStateChange?: () => void
}

export class McpServerController {
  private config: McpServerConfig = DEFAULT_MCP_CONFIG
  private handle: McpHttpServerHandle | null = null
  private lastError: string | null = null
  private closed = false
  private readonly options: McpServerControllerOptions

  constructor(options: McpServerControllerOptions) {
    this.options = options
  }

  async start(): Promise<void> {
    if (this.closed) return
    await this.reload()
  }

  isRunning(): boolean {
    return this.handle !== null
  }

  async reload(): Promise<McpServerStatus> {
    if (this.closed) return this.status()
    let raw: unknown
    try {
      raw = this.options.loadConfig()
    } catch (err) {
      this.options.logError?.(err)
      return this.status()
    }
    const { config: next, warnings } = parseMcpConfig(raw)
    for (const warning of warnings) this.options.log?.(`config warning: ${warning}`)

    const wasRunning = this.handle !== null
    const prev = this.config
    this.config = next

    if (!next.enabled) {
      this.lastError = null
      if (this.handle) {
        await this.handle.close()
        this.handle = null
        this.options.log?.("HTTP MCP server stopped")
        this.options.onStateChange?.()
      }
      return this.status()
    }

    if (!this.options.handlePayload) {
      this.lastError = "daemon runtime does not support MCP payload handling"
      return this.status()
    }

    const bindChanged =
      this.handle !== null && (this.handle.host !== next.host || (next.port !== 0 && this.handle.port !== next.port))
    if (this.handle && !bindChanged && prev.enabled) {
      this.handle.updateMode(next.mode)
      this.lastError = null
      return this.status()
    }

    if (this.handle) {
      await this.handle.close()
      this.handle = null
    }

    try {
      const token = loadOrCreateMcpToken(this.options.homeDir)
      const started = await startMcpHttpServer({
        host: next.host,
        port: next.port,
        mode: next.mode,
        token,
        handlePayload: this.options.handlePayload,
        onLog: this.options.log,
      })
      if (this.closed) {
        await started.close()
      } else {
        this.handle = started
        this.lastError = null
        this.options.log?.(`HTTP MCP server listening on ${started.endpointUrl} (mode=${next.mode})`)
        if (!wasRunning) this.options.onStateChange?.()
      }
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err)
      this.options.logError?.(err)
      this.handle = null
      if (wasRunning) this.options.onStateChange?.()
    }
    return this.status()
  }

  status(): McpServerStatus {
    return {
      enabled: this.config.enabled,
      running: this.handle !== null,
      host: this.handle?.host ?? this.config.host,
      configuredPort: this.config.port,
      port: this.handle?.port ?? null,
      endpointUrl: this.handle?.endpointUrl ?? null,
      mode: this.config.mode,
      tokenConfigured: readMcpToken(this.options.homeDir) !== null,
      lastError: this.lastError,
    }
  }

  tokenInfo(rotate = false): McpTokenInfo {
    const token = loadOrCreateMcpToken(this.options.homeDir, rotate)
    if (rotate && this.handle) {
      this.handle.updateToken(token)
      this.options.log?.("HTTP MCP Bearer token rotated")
    }
    const host = this.handle?.host ?? this.config.host
    const port = this.handle?.port ?? this.config.port
    return {
      token,
      endpointUrl: this.handle?.endpointUrl ?? mcpEndpointUrl(host, port),
      host,
      port,
      mode: this.config.mode,
      enabled: this.config.enabled,
      running: this.handle !== null,
    }
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    if (this.handle) {
      const active = this.handle
      this.handle = null
      await active.close()
    }
  }
}
