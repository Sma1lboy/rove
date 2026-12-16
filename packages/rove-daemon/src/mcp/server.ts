import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { mcpEndpointUrl, validateMcpBindHost } from "./config.ts"
import { mcpTokenMatches } from "./token.ts"
import type { McpBindHost, McpMode } from "./types.ts"

const MAX_BODY_BYTES = 2 * 1024 * 1024
const SUPPORTED_PROTOCOL_VERSIONS = new Set(["2025-06-18", "2025-03-26", "2024-11-05"])

export type McpHttpPayloadHandler = (payload: unknown, mode: McpMode) => Promise<unknown | null>

export interface McpHttpServerOptions {
  readonly host: McpBindHost
  readonly port: number
  readonly mode: McpMode
  readonly token: string
  readonly handlePayload: McpHttpPayloadHandler
  readonly onLog?: (line: string) => void
}

export interface McpHttpServerHandle {
  readonly host: McpBindHost
  readonly port: number
  readonly endpointUrl: string
  updateMode(mode: McpMode): void
  updateToken(token: string): void
  close(): Promise<void>
}

function isLoopbackHostHeader(raw: string | undefined): boolean {
  if (!raw) return true
  const trimmed = raw.trim().toLowerCase()
  if (trimmed.startsWith("[::1]")) {
    const rest = trimmed.slice(5)
    return rest === "" || /^:\d+$/.test(rest)
  }
  const hostname = trimmed.split(":")[0]
  return hostname === "127.0.0.1" || hostname === "localhost"
}

function isLoopbackOrigin(raw: string | undefined): boolean {
  if (!raw) return true
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false
    const bare = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "")
    return bare === "127.0.0.1" || bare === "::1" || bare === "localhost"
  } catch {
    return false
  }
}

function extractBearerToken(req: IncomingMessage): string | null {
  const header = req.headers.authorization
  if (typeof header !== "string") return null
  if (!header.startsWith("Bearer ")) return null
  const token = header.slice("Bearer ".length).trim()
  return token.length > 0 ? token : null
}

function readJsonBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    let done = false
    req.on("data", (chunk: Buffer | string) => {
      if (done) return
      const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk
      total += buf.length
      if (total > MAX_BODY_BYTES) {
        done = true
        reject(Object.assign(new Error("request body exceeds 2 MiB limit"), { statusCode: 413 }))
        req.destroy()
        return
      }
      chunks.push(buf)
    })
    req.on("end", () => {
      if (!done) {
        done = true
        resolve(Buffer.concat(chunks))
      }
    })
    req.on("error", (err) => {
      if (!done) {
        done = true
        reject(err)
      }
    })
  })
}

function writeJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extraHeaders,
  })
  res.end(text)
}

function validateMcpHttpRequest(
  req: IncomingMessage,
  res: ServerResponse,
  currentToken: string,
  onLog?: (line: string) => void,
): boolean {
  const urlPath = (req.url ?? "/").split("?")[0] ?? "/"
  if (urlPath !== "/mcp") {
    writeJson(res, 404, { error: "not_found", message: "MCP endpoint is POST /mcp" })
    return false
  }
  if (!isLoopbackHostHeader(req.headers.host)) {
    onLog?.(`rejected non-loopback Host header: ${String(req.headers.host)}`)
    writeJson(res, 403, { error: "forbidden", message: "non-loopback Host header rejected" })
    return false
  }
  if (!isLoopbackOrigin(typeof req.headers.origin === "string" ? req.headers.origin : undefined)) {
    onLog?.(`rejected non-loopback Origin header: ${String(req.headers.origin)}`)
    writeJson(res, 403, { error: "forbidden", message: "non-loopback Origin header rejected" })
    return false
  }
  const presented = extractBearerToken(req)
  if (!mcpTokenMatches(currentToken, presented)) {
    writeJson(
      res,
      401,
      { error: "unauthorized", message: "missing or invalid Bearer token" },
      { "WWW-Authenticate": 'Bearer realm="rove-mcp"' },
    )
    return false
  }
  if (req.method !== "POST") {
    writeJson(
      res,
      405,
      { error: "method_not_allowed", message: "use POST /mcp for JSON-RPC requests" },
      { Allow: "POST" },
    )
    return false
  }
  const protoHeader = req.headers["mcp-protocol-version"]
  if (typeof protoHeader === "string" && protoHeader.trim() && !SUPPORTED_PROTOCOL_VERSIONS.has(protoHeader.trim())) {
    writeJson(res, 400, {
      jsonrpc: "2.0",
      id: null,
      error: { code: -32600, message: `Unsupported MCP-Protocol-Version: ${protoHeader.trim()}` },
    })
    return false
  }
  return true
}

async function parseMcpRequestBody(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<{ ok: true; payload: unknown } | { ok: false }> {
  let rawBody: Buffer
  try {
    rawBody = await readJsonBody(req)
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode === 413 ? 413 : 400
    writeJson(res, status, {
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: err instanceof Error ? err.message : "failed to read request body" },
    })
    return { ok: false }
  }

  try {
    return { ok: true, payload: JSON.parse(rawBody.toString("utf8")) }
  } catch {
    writeJson(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })
    return { ok: false }
  }
}

async function handleMcpHttpRequest(
  req: IncomingMessage,
  res: ServerResponse,
  state: { mode: McpMode; token: string },
  options: McpHttpServerOptions,
): Promise<void> {
  if (!validateMcpHttpRequest(req, res, state.token, options.onLog)) return
  const parsed = await parseMcpRequestBody(req, res)
  if (!parsed.ok) return

  try {
    const reply = await options.handlePayload(parsed.payload, state.mode)
    if (reply === null) {
      res.writeHead(202, { "Cache-Control": "no-store" })
      res.end()
      return
    }
    writeJson(res, 200, reply)
  } catch (err) {
    options.onLog?.(`handler error: ${err instanceof Error ? err.message : String(err)}`)
    writeJson(res, 500, {
      jsonrpc: "2.0",
      id: null,
      error: { code: -32603, message: err instanceof Error ? err.message : "internal error" },
    })
  }
}

function listenMcpServer(server: Server, port: number, host: McpBindHost): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      server.off("listening", onListening)
      reject(err)
    }
    const onListening = () => {
      server.off("error", onError)
      resolve()
    }
    server.once("error", onError)
    server.once("listening", onListening)
    server.listen(port, host)
  })
}

export async function startMcpHttpServer(options: McpHttpServerOptions): Promise<McpHttpServerHandle> {
  const host = validateMcpBindHost(options.host)
  if (!host) {
    throw new Error(`MCP HTTP server must bind to loopback ("127.0.0.1" or "::1"), got "${String(options.host)}"`)
  }
  const state = { mode: options.mode, token: options.token }
  const server: Server = createServer((req, res) => {
    void handleMcpHttpRequest(req, res, state, options)
  })

  await listenMcpServer(server, options.port, host)

  const addr = server.address() as AddressInfo | null
  const boundPort = addr?.port ?? options.port
  const endpointUrl = mcpEndpointUrl(host, boundPort)

  return {
    host,
    port: boundPort,
    endpointUrl,
    updateMode(mode: McpMode) {
      state.mode = mode
    },
    updateToken(token: string) {
      state.token = token
    },
    close() {
      return new Promise<void>((resolve) => {
        server.close(() => resolve())
      })
    },
  }
}
