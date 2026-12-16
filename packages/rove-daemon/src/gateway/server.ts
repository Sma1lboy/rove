import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { validateBindHost } from "./config.ts"
import {
  constantTimeTokenEquals,
  extractClientToken,
  mintGatewayToken,
  writeJson,
  writeProtocolError,
} from "./http-helpers.ts"
import { type GatewayCredentialDeps, isGatewayKeychainSupported } from "./keychain.ts"
import { type GatewayFetch, type ProxyForwardContext, forwardProxyRequest } from "./proxy-forward.ts"
import { ProviderGatewayRouter } from "./router.ts"
import type {
  GatewayLogEvent,
  GatewayProviderProtocol,
  ProviderGatewayConfig,
  ProviderGatewaySessionEnv,
  ProviderGatewayStatus,
} from "./types.ts"

export type { GatewayFetch } from "./proxy-forward.ts"

export interface ProviderGatewayServerOptions {
  readonly config: ProviderGatewayConfig
  readonly credentialDeps?: GatewayCredentialDeps
  readonly fetchImpl?: GatewayFetch
  readonly onLog?: (event: GatewayLogEvent) => void
  readonly now?: () => number
  readonly token?: string
}

export interface ProviderGatewayHandle {
  readonly baseUrl: string
  readonly host: "127.0.0.1" | "::1"
  readonly port: number
  status(): ProviderGatewayStatus
  sessionEnv(): ProviderGatewaySessionEnv
  updateConfig(config: ProviderGatewayConfig): void
  resetCooldown(providerId?: string): number
  close(): Promise<void>
}

function writeModelsResponse(router: ProviderGatewayRouter, res: ServerResponse): void {
  const models = new Set<string>()
  for (const p of router.getConfig().providers) {
    if (!p.enabled) continue
    for (const m of p.models) if (!m.includes("*")) models.add(m)
  }
  writeJson(res, 200, {
    object: "list",
    data: [...models].map((id) => ({ id, object: "model", owned_by: "rove-gateway" })),
  })
}

function dispatchProxyRoute(
  ctx: ProxyForwardContext,
  req: IncomingMessage,
  res: ServerResponse,
  inboundProtocol: GatewayProviderProtocol,
  endpointPath: string,
): void {
  void forwardProxyRequest(ctx, req, res, inboundProtocol, endpointPath).catch((err) => {
    if (!res.headersSent) {
      writeProtocolError(res, inboundProtocol, 500, err instanceof Error ? err.message : String(err))
    } else if (!res.writableEnded) {
      res.end()
    }
  })
}

function routeGatewayRequest(
  ctx: ProxyForwardContext,
  token: string,
  getStatus: () => ProviderGatewayStatus,
  req: IncomingMessage,
  res: ServerResponse,
): void {
  const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname
  const inboundProtocol: GatewayProviderProtocol = pathname.startsWith("/v1/messages") ? "anthropic" : "openai"

  const presented = extractClientToken(req)
  if (!presented || !constantTimeTokenEquals(presented, token)) {
    ctx.router.emitLog({ event: "auth_failed", reason: `unauthorized ${req.method ?? "GET"} ${pathname}` })
    writeProtocolError(res, inboundProtocol, 401, "invalid or missing gateway token")
    return
  }

  if (req.method === "GET" && pathname === "/health") {
    writeJson(res, 200, { ok: true, status: getStatus() })
    return
  }

  if (req.method === "GET" && (pathname === "/v1/models" || pathname === "/models")) {
    writeModelsResponse(ctx.router, res)
    return
  }

  if (req.method === "POST" && (pathname === "/v1/messages" || pathname === "/v1/messages/count_tokens")) {
    dispatchProxyRoute(ctx, req, res, "anthropic", pathname)
    return
  }

  if (req.method === "POST" && (pathname === "/v1/chat/completions" || pathname === "/chat/completions")) {
    dispatchProxyRoute(ctx, req, res, "openai", "/v1/chat/completions")
    return
  }

  writeProtocolError(res, inboundProtocol, 404, `unsupported route: ${req.method ?? "GET"} ${pathname}`)
}

function listenGatewayServer(server: Server, port: number, host: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(port, host, () => {
      server.off("error", reject)
      resolve()
    })
  })
}

export async function startProviderGateway(options: ProviderGatewayServerOptions): Promise<ProviderGatewayHandle> {
  const host = validateBindHost(options.config.host)
  if (!host) {
    throw new Error(
      `provider gateway must bind to loopback ("127.0.0.1" or "::1"), got "${String(options.config.host)}"`,
    )
  }
  const token = options.token ?? mintGatewayToken()
  const fetchImpl: GatewayFetch = options.fetchImpl ?? ((url, init) => fetch(url, init))
  const now = options.now ?? (() => Date.now())
  const router = new ProviderGatewayRouter(options.config, {
    now,
    onLog: options.onLog,
    credentialDeps: options.credentialDeps,
  })
  const forwardCtx: ProxyForwardContext = { router, fetchImpl, now, credentialDeps: options.credentialDeps }

  let getStatus = (): ProviderGatewayStatus => handle.status()
  const server: Server = createServer((req, res) => {
    routeGatewayRequest(forwardCtx, token, getStatus, req, res)
  })

  await listenGatewayServer(server, options.config.port, host)

  const addr = server.address() as AddressInfo
  const boundPort = addr.port
  const baseUrl = host === "::1" ? `http://[::1]:${boundPort}` : `http://${host}:${boundPort}`
  let closed = false
  let closing: Promise<void> | null = null

  router.emitLog({ event: "started", reason: `listening on ${baseUrl}` })

  const handle: ProviderGatewayHandle = {
    baseUrl,
    host,
    port: boundPort,
    status() {
      const cfg = router.getConfig()
      return {
        enabled: cfg.enabled,
        running: !closed,
        host,
        port: closed ? null : boundPort,
        baseUrl: closed ? null : baseUrl,
        injectMode: cfg.injectMode,
        keychainSupported: isGatewayKeychainSupported(options.credentialDeps),
        providers: router.providerStatuses(),
      }
    },
    sessionEnv() {
      const cfg = router.getConfig()
      return {
        enabled: cfg.enabled,
        running: !closed,
        baseUrl: closed ? null : baseUrl,
        token: closed ? null : token,
        injectMode: cfg.injectMode,
      }
    },
    updateConfig(next) {
      router.updateConfig(next)
    },
    resetCooldown(providerId) {
      return router.resetCooldown(providerId)
    },
    close() {
      closing ??= (async () => {
        closed = true
        await new Promise<void>((resolve) => server.close(() => resolve()))
        router.emitLog({ event: "stopped", reason: `closed ${baseUrl}` })
      })()
      return closing
    },
  }
  getStatus = () => handle.status()

  return handle
}
