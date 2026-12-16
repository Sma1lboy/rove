import { addDevice, browserOriginAllowed, deviceOf, listDevices, presentedToken, revokeDevice } from "./auth.ts"
import {
  type Lock,
  MAX_PASSWORD_LENGTH,
  lockOf,
  readLockout,
  readPassword,
  recordFailure,
  recordSuccess,
  verifyPassword,
  webPasswordPaths,
  writeLockout,
} from "./web-password.ts"

export interface WebLoginOptions {
  readonly bridgeDir: string
  readonly devicesPath: string
  readonly publicHost: string | null
  readonly trustForwardedIp: boolean
  readonly enabled?: () => boolean
  readonly log: (line: string) => void
  readonly now?: () => number
  readonly failureDelayMs?: () => number
  readonly onRevoked?: (device: string) => void
}

export interface WebLogin {
  handle(req: Request, peer: string): Promise<Response | null>
}

interface LoginContext {
  readonly opts: WebLoginOptions
  readonly paths: ReturnType<typeof webPasswordPaths>
  readonly now: () => number
  readonly delay: () => number
  readonly serial: <T>(fn: () => Promise<T>) => Promise<T>
}

const MAX_BODY_BYTES = 4096
const LOOPBACK = /^(127\.|::1$|::ffff:127\.)/

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  })

export function loginDeviceName(devicesPath: string, now: Date, prefix = "web-login"): string {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15)
  const taken = new Set(listDevices(devicesPath).map((d) => d.name))
  const base = `${prefix}-${stamp}`
  if (!taken.has(base)) return base
  let n = 2
  while (taken.has(`${base}-${n}`)) n++
  return `${base}-${n}`
}

function clientIp(opts: WebLoginOptions, req: Request, peer: string): string {
  const forwarded = req.headers.get("cf-connecting-ip")?.trim()
  if (opts.trustForwardedIp && forwarded && LOOPBACK.test(peer) && /^[0-9A-Fa-f:.]{2,45}$/.test(forwarded)) {
    return forwarded
  }
  return peer
}

function isSameOrigin(opts: WebLoginOptions, req: Request): boolean {
  const origin = req.headers.get("origin")
  if (origin === null || !browserOriginAllowed(origin, req.headers.get("host"), opts.publicHost)) return false
  const site = req.headers.get("sec-fetch-site")
  return site === null || site === "same-origin"
}

function lockedResponse(lock: Lock): Response {
  return lock.kind === "global"
    ? json(429, { error: "locked; unlock on the host", locked: "global" })
    : json(
        429,
        { error: "locked", locked: "ip", retryAfterSeconds: Math.ceil(lock.retryAfterMs / 1000) },
        { "Retry-After": String(Math.ceil(lock.retryAfterMs / 1000)) },
      )
}

async function readLoginPassword(req: Request): Promise<string | Response> {
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    return json(415, { error: "expected application/json" })
  }
  const body = await req.text()
  if (body.length > MAX_BODY_BYTES) return json(413, { error: "too large" })
  let password: unknown
  try {
    password = (JSON.parse(body) as { password?: unknown })?.password
  } catch {
    password = undefined
  }
  if (typeof password !== "string" || password.length === 0 || password.length > MAX_PASSWORD_LENGTH) {
    return json(400, { error: "expected {password}" })
  }
  return password
}

async function handleLogin(ctx: LoginContext, req: Request, peer: string): Promise<Response> {
  const { opts, paths, now, delay, serial } = ctx
  const stamp = () => new Date(now()).toISOString()
  const ip = clientIp(opts, req, peer)
  if (!isSameOrigin(opts, req)) {
    opts.log(`[rove-bridge] ${stamp()} 403 from ${ip}: cross-origin /login from ${req.headers.get("origin")}`)
    return json(403, { error: "forbidden" })
  }
  const entered = await readLoginPassword(req)
  if (entered instanceof Response) return entered
  const outcome = await serial(async () => {
    const record = readPassword(paths.password)
    if (!record) return { kind: "gone" as const }
    const state = readLockout(paths.lockout)
    const held = lockOf(state, ip, now())
    if (held) return { kind: "locked" as const, lock: held }
    if (await verifyPassword(record, entered)) {
      writeLockout(paths.lockout, recordSuccess(state, ip))
      const name = loginDeviceName(opts.devicesPath, new Date(now()))
      return { kind: "ok" as const, name, token: addDevice(opts.devicesPath, name, new Date(now())) }
    }
    const next = recordFailure(state, ip, now())
    writeLockout(paths.lockout, next.state)
    return { kind: "failed" as const, lock: next.lock, count: next.state.failures.length }
  })
  switch (outcome.kind) {
    case "gone":
      return json(404, { error: "not found" })
    case "locked":
      opts.log(`[rove-bridge] ${stamp()} login refused from ${ip}: locked (${outcome.lock.kind})`)
      return lockedResponse(outcome.lock)
    case "ok":
      opts.log(`[rove-bridge] ${stamp()} login from ${ip}: minted device ${outcome.name}`)
      return json(200, { token: outcome.token, device: outcome.name })
    case "failed": {
      opts.log(`[rove-bridge] ${stamp()} login failed from ${ip} (${outcome.count} in 24h)`)
      if (outcome.lock?.kind === "ip") opts.log(`[rove-bridge] ${stamp()} locked ${ip} for 15 minutes`)
      if (outcome.lock?.kind === "global") {
        opts.log(`[rove-bridge] ${stamp()} password login locked for everyone; run \`rove --web --unlock\``)
      }
      await new Promise((resolve) => setTimeout(resolve, delay()))
      return outcome.lock ? lockedResponse(outcome.lock) : json(401, { error: "login failed" })
    }
  }
}

function handleLogout(ctx: LoginContext, req: Request, peer: string): Response {
  const { opts, now } = ctx
  if (!isSameOrigin(opts, req)) return json(403, { error: "forbidden" })
  const device = deviceOf(opts.devicesPath, presentedToken(req))
  if (device && revokeDevice(opts.devicesPath, device)) {
    opts.log(
      `[rove-bridge] ${new Date(now()).toISOString()} device ${device} signed out from ${clientIp(opts, req, peer)}`,
    )
    opts.onRevoked?.(device)
  }
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } })
}

export function createWebLogin(opts: WebLoginOptions): WebLogin {
  const paths = webPasswordPaths(opts.bridgeDir)
  let queue: Promise<unknown> = Promise.resolve()
  const ctx: LoginContext = {
    opts,
    paths,
    now: opts.now ?? Date.now,
    delay: opts.failureDelayMs ?? (() => 300 + Math.floor(Math.random() * 200)),
    serial: <T>(fn: () => Promise<T>): Promise<T> => {
      const run = queue.then(fn, fn)
      queue = run.catch(() => {})
      return run
    },
  }

  return {
    async handle(req, peer) {
      const path = new URL(req.url).pathname
      if (path === "/logout" && req.method === "POST") return handleLogout(ctx, req, peer)
      if (path !== "/login") return null
      if (opts.enabled?.() === false) return null
      if (!readPassword(paths.password)) return null
      if (req.method === "GET") return json(200, { password: true })
      if (req.method === "POST") return handleLogin(ctx, req, peer)
      return json(405, { error: "method not allowed" }, { Allow: "GET, POST" })
    },
  }
}
