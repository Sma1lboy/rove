import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"

/**
 * The persisted pairing token. Minted on first start, reused afterwards so a
 * paired phone survives bridge restarts; `rotate` mints a fresh one. Revoking
 * the per-device tokens as well is `revokeAllDevices`. Owner-only file.
 */
export function loadOrCreateToken(path: string, rotate = false): string {
  if (!rotate && existsSync(path)) {
    const saved = readFileSync(path, "utf8").trim()
    if (/^[A-Za-z0-9_-]{43}$/.test(saved)) return saved
  }
  // 32 random bytes, base64url (43 chars).
  const token = randomBytes(32).toString("base64url")
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  writeFileSync(path, `${token}\n`, { mode: 0o600 })
  chmodSync(path, 0o600)
  return token
}

/** Constant-time compare; length mismatch is rejected without leaking where. */
export function tokenMatches(expected: string, presented: string | null | undefined): boolean {
  if (!presented) return false
  const a = Buffer.from(expected)
  const b = Buffer.from(presented)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

/** The protocol a browser offers alongside its token, and the one the upgrade echoes back. */
export const WEB_SUBPROTOCOL = "rove.v1"
const TOKEN_SUBPROTOCOL_PREFIX = "rove.bearer."

/**
 * The token a WebSocket upgrade presents. Phones send `Authorization: Bearer`;
 * a browser cannot set that header, so it offers `rove.bearer.<token>` as a
 * `Sec-WebSocket-Protocol` instead. Never the query string: a URL token lands
 * in proxy and tunnel access logs, so only the pairing QR carries one.
 */
export function presentedToken(req: Request, allowQuery = false): string | null {
  const header = req.headers.get("authorization")
  if (header?.startsWith("Bearer ")) return header.slice("Bearer ".length).trim()
  for (const offered of (req.headers.get("sec-websocket-protocol") ?? "").split(",")) {
    const name = offered.trim()
    if (name.startsWith(TOKEN_SUBPROTOCOL_PREFIX)) return name.slice(TOKEN_SUBPROTOCOL_PREFIX.length)
  }
  // Only the relay ingress: its URLs exist inside the E2E tunnel and on loopback, never in a proxy log.
  return allowQuery ? new URL(req.url).searchParams.get("token") : null
}

/**
 * A browser request's `Origin` is this page: the same host:port the request was sent to, or
 * `https://<publicHost>` when a tunnel serves the page under that name (`--public-host`).
 */
export function browserOriginAllowed(origin: string, host: string | null, publicHost: string | null): boolean {
  try {
    const url = new URL(origin)
    if (host !== null && url.host === host.toLowerCase()) return true
    return publicHost !== null && url.protocol === "https:" && url.host === publicHost.toLowerCase()
  } catch {
    return false
  }
}

/** True when the upgrade came from the browser client, which must get its protocol echoed. */
export function offersWebSubprotocol(req: Request): boolean {
  return (req.headers.get("sec-websocket-protocol") ?? "").split(",").some((p) => p.trim() === WEB_SUBPROTOCOL)
}

/**
 * The link `rove --web` prints. The token rides in the fragment, which the
 * browser never sends: it reaches no server or proxy log. The page moves it
 * into storage and strips it from the address bar before anything else runs.
 */
export function webUrl(opts: { host: string; port: number; token: string; tls: boolean }): string {
  const shown = opts.host.includes(":") ? `[${opts.host}]` : opts.host
  const origin = opts.tls ? `https://${shown}` : `http://${shown}:${opts.port}`
  return `${origin}/#token=${opts.token}`
}

/**
 * `--preset relay`'s link: the relay Worker serves the page, and the fragment (never sent to the
 * Worker) carries the pairing code and the bridge token. Both are passwords.
 */
export function relayLink(opts: { server: string; code: string; token: string }): string {
  return `${opts.server}/#code=${opts.code}&token=${opts.token}`
}

/**
 * The URL the phone scans once; it IS the credential, so treat it like a
 * password. The app reads `token`/`preset` out of it and never dials it as is.
 * TLS endpoints (a tunnel or `tailscale serve`) are reached on the default port.
 */
export function pairingUrl(opts: {
  host: string
  port: number
  token: string
  tls: boolean
  preset: "none" | "tailscale" | "cf" | "relay"
}): string {
  const shown = opts.host.includes(":") ? `[${opts.host}]` : opts.host
  const origin = opts.tls ? `wss://${shown}` : `ws://${shown}:${opts.port}`
  const preset = opts.preset === "none" ? "" : `&preset=${opts.preset}`
  return `${origin}/?token=${opts.token}${preset}`
}

/**
 * Per-device credentials: each phone or browser (a password login is one too) gets its own token,
 * revoked on its own beside the shared one. Only a SHA-256 of each token is kept, owner-only, so the
 * file cannot be replayed as a credential.
 */
export interface DeviceRecord {
  readonly name: string
  readonly sha256: string
  readonly createdAt: string
  /** Its last `hello` or disconnect; absent until a bridge that records it sees the device. */
  readonly lastSeenAt?: string
  /** The user agent its page reported in `hello`; the relay forwards no headers. */
  readonly userAgent?: string
  /** A phone code's deadline for its first connection; past it, a never-seen token is dead. Older tokens have none. */
  readonly pairBy?: string
}

/** Minted for a QR that was never scanned: it stops authenticating once `pairBy` passes with no connection. */
const unpairedExpired = (d: DeviceRecord, now: Date): boolean =>
  !d.lastSeenAt && !!d.pairBy && Date.parse(d.pairBy) <= now.getTime()

const hashToken = (token: string): string => createHash("sha256").update(token).digest("hex")

export function listDevices(path: string): DeviceRecord[] {
  if (!existsSync(path)) return []
  try {
    const raw: unknown = JSON.parse(readFileSync(path, "utf8"))
    return Array.isArray(raw)
      ? raw.filter(
          (d): d is DeviceRecord =>
            !!d && typeof d === "object" && typeof d.name === "string" && /^[0-9a-f]{64}$/.test(d.sha256),
        )
      : []
  } catch {
    return []
  }
}

// Rewritten on every connect, so through a rename: a torn file would read as no devices and sign every one out.
function writeDevices(path: string, devices: readonly DeviceRecord[]): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify(devices, null, 2)}\n`, { mode: 0o600 })
  chmodSync(tmp, 0o600)
  renameSync(tmp, path)
}

/** Stamp `name` as seen now (and the user agent it reported); no-op for a name with no token. */
export function noteDeviceSeen(path: string, name: string, userAgent?: string, now: Date = new Date()): void {
  const devices = listDevices(path)
  if (!devices.some((d) => d.name === name)) return
  const ua = userAgent?.slice(0, 300)
  writeDevices(
    path,
    devices.map((d) =>
      d.name === name ? { ...d, lastSeenAt: now.toISOString(), ...(ua ? { userAgent: ua } : {}) } : d,
    ),
  )
}

/**
 * Mint a token for `name`, replacing any it had. Returns the token; only its hash is stored. With `pairWithinMs`
 * it must connect within that window or it expires. Every mint also drops the codes already expired.
 */
export function addDevice(path: string, name: string, now: Date = new Date(), pairWithinMs?: number): string {
  if (!/^[\w.-]{1,40}$/.test(name)) throw new Error(`device name must be 1-40 letters, digits, . _ or -, got ${name}`)
  const token = randomBytes(32).toString("base64url")
  const rest = listDevices(path).filter((d) => d.name !== name && !unpairedExpired(d, now))
  const pairBy = pairWithinMs === undefined ? {} : { pairBy: new Date(now.getTime() + pairWithinMs).toISOString() }
  writeDevices(path, [...rest, { name, sha256: hashToken(token), createdAt: now.toISOString(), ...pairBy }])
  return token
}

/** Drop the codes that expired unscanned; returns what is left. */
export function pruneUnpaired(path: string, now: Date = new Date()): DeviceRecord[] {
  const devices = listDevices(path)
  const live = devices.filter((d) => !unpairedExpired(d, now))
  if (live.length !== devices.length) writeDevices(path, live)
  return live
}

/** Forget `name`'s token; true when there was one. */
export function revokeDevice(path: string, name: string): boolean {
  const devices = listDevices(path)
  const rest = devices.filter((d) => d.name !== name)
  if (rest.length === devices.length) return false
  writeDevices(path, rest)
  return true
}

/** Forget every device token (`--rotate-token`); returns how many there were. */
export function revokeAllDevices(path: string): number {
  const count = listDevices(path).length
  if (count > 0) writeDevices(path, [])
  return count
}

/**
 * The credentials a bridge start serves with. `rotate` mints a new shared token AND forgets every device
 * token, so a leaked link of either kind stops working; it runs before `device` mints that device's token.
 */
export function startupCredentials(opts: {
  readonly tokenPath: string
  readonly devicesPath: string
  readonly rotate: boolean
  readonly device?: string | null
}): { readonly sharedToken: string; readonly token: string; readonly revoked: number } {
  const sharedToken = loadOrCreateToken(opts.tokenPath, opts.rotate)
  const revoked = opts.rotate ? revokeAllDevices(opts.devicesPath) : 0
  const token = opts.device ? addDevice(opts.devicesPath, opts.device) : sharedToken
  return { sharedToken, token, revoked }
}

/** The device a presented token belongs to, or null. Constant-time per record. */
export function deviceOf(path: string, presented: string | null | undefined, now: Date = new Date()): string | null {
  if (!presented) return null
  const hash = Buffer.from(hashToken(presented))
  for (const device of listDevices(path)) {
    if (unpairedExpired(device, now)) continue
    const stored = Buffer.from(device.sha256)
    if (stored.length === hash.length && timingSafeEqual(stored, hash)) return device.name
  }
  return null
}
