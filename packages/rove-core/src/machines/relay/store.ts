import { randomBytes } from "node:crypto"
import { chmodSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { homeDir } from "../../env.ts"

export interface HostPairing {
  readonly secret: string
  readonly server: string
  readonly peerName: string
  readonly peerRove?: string
  readonly createdAt: string
}

export interface ControllerLink {
  readonly secret: string
  readonly server: string
  readonly hostName: string
}

export function relayDir(home = homeDir()): string {
  return join(home, ".rove", "machine-relay")
}

// One file per pairing: saving is an atomic rename and revoking an unlink, so two processes
// never read-modify-write a shared file and a revoked pairing cannot be written back.
type Kind = "hosts" | "links" | "seen"

const ID = /^[0-9a-f]{16}$/

function fileOf(kind: Kind, id: string, home: string): string | null {
  return ID.test(id) ? join(relayDir(home), kind, `${id}.json`) : null
}

function readOne<T>(kind: Kind, id: string, home: string): T | null {
  const path = fileOf(kind, id, home)
  if (!path) return null
  try {
    const raw: unknown = JSON.parse(readFileSync(path, "utf8"))
    return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as T) : null
  } catch {
    return null
  }
}

function readAll<T>(kind: Kind, home: string): Record<string, T> {
  const out: Record<string, T> = {}
  let names: string[] = []
  try {
    names = readdirSync(join(relayDir(home), kind))
  } catch {
    return out
  }
  for (const name of names) {
    const id = name.replace(/\.json$/, "")
    const value = name.endsWith(".json") ? readOne<T>(kind, id, home) : null
    if (value) out[id] = value
  }
  return out
}

function writeOne(kind: Kind, id: string, value: unknown, home: string): void {
  const path = fileOf(kind, id, home)
  if (!path) throw new Error(`not a pairing id: ${id}`)
  mkdirSync(join(relayDir(home), kind), { recursive: true, mode: 0o700 })
  chmodSync(relayDir(home), 0o700)
  const tmp = `${path}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  renameSync(tmp, path)
}

// false only when there was nothing to remove; any other failure throws, so no caller can
// report a pairing as gone while its file (and the access it grants) is still there.
function removeOne(kind: Kind, id: string, home: string): boolean {
  const path = fileOf(kind, id, home)
  if (!path) return false
  try {
    unlinkSync(path)
    return true
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return false
    throw err
  }
}

export function newPairingId(): string {
  return randomBytes(8).toString("hex")
}

export function newPairingSecret(): string {
  return randomBytes(32).toString("base64url")
}

export function readHostPairings(home = homeDir()): Record<string, HostPairing> {
  return readAll<HostPairing>("hosts", home)
}

export function readHostPairing(id: string, home = homeDir()): HostPairing | null {
  return readOne<HostPairing>("hosts", id, home)
}

export function saveHostPairing(id: string, pairing: HostPairing, home = homeDir()): void {
  writeOne("hosts", id, pairing, home)
}

export function removeHostPairing(id: string, home = homeDir()): boolean {
  const removed = removeOne("hosts", id, home)
  try {
    removeOne("seen", id, home)
  } catch {}
  return removed
}

export function readLink(id: string, home = homeDir()): ControllerLink | null {
  return readOne<ControllerLink>("links", id, home)
}

export function saveLink(id: string, link: ControllerLink, home = homeDir()): void {
  writeOne("links", id, link, home)
}

export function removeLink(id: string, home = homeDir()): void {
  removeOne("links", id, home)
}

export function readHostSeen(home = homeDir()): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [id, v] of Object.entries(readAll<{ at?: unknown }>("seen", home))) {
    if (typeof v.at === "string") out[id] = v.at
  }
  return out
}

export function noteHostSeen(id: string, home = homeDir()): void {
  // A revoked pairing leaves no seen file behind.
  if (readHostPairing(id, home)) writeOne("seen", id, { at: new Date().toISOString() }, home)
}
