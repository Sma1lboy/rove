import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"

export function loadOrCreateToken(path: string, rotate = false): string {
  if (!rotate && existsSync(path)) {
    const saved = readFileSync(path, "utf8").trim()
    if (/^[A-Za-z0-9_-]{43}$/.test(saved)) return saved
  }
  const token = randomBytes(32).toString("base64url")
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  writeFileSync(path, `${token}\n`, { mode: 0o600 })
  chmodSync(path, 0o600)
  return token
}

export function tokenMatches(expected: string, presented: string | null | undefined): boolean {
  if (!presented) return false
  const a = Buffer.from(expected)
  const b = Buffer.from(presented)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

export const WEB_SUBPROTOCOL = "rove.v1"
const TOKEN_SUBPROTOCOL_PREFIX = "rove.bearer."

export function presentedToken(req: Request, allowQuery = false): string | null {
  const header = req.headers.get("authorization")
  if (header?.startsWith("Bearer ")) return header.slice("Bearer ".length).trim()
  for (const offered of (req.headers.get("sec-websocket-protocol") ?? "").split(",")) {
    const name = offered.trim()
    if (name.startsWith(TOKEN_SUBPROTOCOL_PREFIX)) return name.slice(TOKEN_SUBPROTOCOL_PREFIX.length)
  }
  return allowQuery ? new URL(req.url).searchParams.get("token") : null
}

export function browserOriginAllowed(origin: string, host: string | null, publicHost: string | null): boolean {
  try {
    const url = new URL(origin)
    if (host !== null && url.host === host.toLowerCase()) return true
    return publicHost !== null && url.protocol === "https:" && url.host === publicHost.toLowerCase()
  } catch {
    return false
  }
}

export function offersWebSubprotocol(req: Request): boolean {
  return (req.headers.get("sec-websocket-protocol") ?? "").split(",").some((p) => p.trim() === WEB_SUBPROTOCOL)
}

export function webUrl(opts: { host: string; port: number; token: string; tls: boolean }): string {
  const shown = opts.host.includes(":") ? `[${opts.host}]` : opts.host
  const origin = opts.tls ? `https://${shown}` : `http://${shown}:${opts.port}`
  return `${origin}/#token=${opts.token}`
}

export function relayLink(opts: { server: string; code: string; token: string }): string {
  return `${opts.server}/#code=${opts.code}&token=${opts.token}`
}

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

export interface DeviceRecord {
  readonly name: string
  readonly sha256: string
  readonly createdAt: string
  readonly lastSeenAt?: string
  readonly userAgent?: string
  readonly pairBy?: string
  readonly approvedAt?: string
}

const unpairedExpired = (d: DeviceRecord, now: Date): boolean =>
  !d.lastSeenAt && !!d.pairBy && Date.parse(d.pairBy) <= now.getTime()

export const PAIRED_PREFIX = "phone-"

export const awaitingApproval = (d: DeviceRecord, now: Date = new Date()): boolean =>
  !d.approvedAt && !d.lastSeenAt && !!d.pairBy && !unpairedExpired(d, now)

export function approveDevice(path: string, name: string, now: Date = new Date()): boolean {
  const devices = listDevices(path)
  if (!devices.some((d) => d.name === name)) return false
  writeDevices(
    path,
    devices.map((d) => (d.name === name ? { ...d, approvedAt: now.toISOString() } : d)),
  )
  return true
}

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

function writeDevices(path: string, devices: readonly DeviceRecord[]): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify(devices, null, 2)}\n`, { mode: 0o600 })
  chmodSync(tmp, 0o600)
  renameSync(tmp, path)
}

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

export function addDevice(path: string, name: string, now: Date = new Date(), pairWithinMs?: number): string {
  if (!/^[\w.-]{1,40}$/.test(name)) throw new Error(`device name must be 1-40 letters, digits, . _ or -, got ${name}`)
  const token = randomBytes(32).toString("base64url")
  const rest = listDevices(path).filter((d) => d.name !== name && !unpairedExpired(d, now))
  const pairBy = pairWithinMs === undefined ? {} : { pairBy: new Date(now.getTime() + pairWithinMs).toISOString() }
  writeDevices(path, [...rest, { name, sha256: hashToken(token), createdAt: now.toISOString(), ...pairBy }])
  return token
}

export function pruneUnpaired(path: string, now: Date = new Date()): DeviceRecord[] {
  const devices = listDevices(path)
  const live = devices.filter((d) => !unpairedExpired(d, now))
  if (live.length !== devices.length) writeDevices(path, live)
  return live
}

export function revokeDevice(path: string, name: string): boolean {
  const devices = listDevices(path)
  const rest = devices.filter((d) => d.name !== name)
  if (rest.length === devices.length) return false
  writeDevices(path, rest)
  return true
}

export function revokeAllDevices(path: string): number {
  const count = listDevices(path).length
  if (count > 0) writeDevices(path, [])
  return count
}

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
