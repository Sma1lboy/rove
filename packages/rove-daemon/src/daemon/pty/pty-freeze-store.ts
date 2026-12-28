import { randomUUID } from "node:crypto"
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { StringDecoder } from "node:string_decoder"
import type { PtySessionExit } from "../contracts/protocol.ts"
import {
  OWNER_ONLY_DIR_MODE,
  OWNER_ONLY_FILE_MODE,
  tightenDirPermissionsSync,
  tightenFilePermissionsSync,
} from "../infra/owner-only.ts"
import { defaultPtyFreezeDir } from "../infra/paths.ts"
import { DEFAULT_TERMINAL_COLORS } from "../tasks/terminal-colors.ts"
import {
  type TerminalModeTrack,
  freshModeTrack,
  normalizeTerminalModes,
  replayStart,
  scanTerminalModes,
} from "../tasks/terminal-modes.ts"
import { KittyTransmits } from "./kitty-transmits.ts"
import type { PtySessionState } from "./pty-host-types.ts"

const FREEZE_VERSION = 1

export interface FrozenPtySession {
  readonly v: number
  readonly key: string
  readonly cwd: string
  readonly command: readonly string[]
  readonly cols: number
  readonly rows: number
  readonly title: string
  readonly totalBytes: number
  readonly exit: PtySessionExit | null
  readonly ringB64: string
  readonly ringModes?: unknown
  readonly evicted?: boolean
  readonly updatedAt: string
}

export interface PtyFreezeSink {
  save(record: FrozenPtySession): void
  saveAsync?(record: FrozenPtySession): void
  drop(key: string): void
}

export interface FreezeableSession {
  readonly key: string
  readonly cwd: string
  readonly command: readonly string[]
  readonly cols: number
  readonly rows: number
  readonly title: string
  readonly totalBytes: number
  readonly exit: PtySessionExit | null
  readonly chunks: readonly Buffer[]
  readonly bytes: number
  readonly ringModes?: TerminalModeTrack
  readonly evicted?: boolean
}

export function freezeSession(session: FreezeableSession, now = new Date()): FrozenPtySession {
  const ring = Buffer.concat(session.chunks as Buffer[])
  return {
    v: FREEZE_VERSION,
    key: session.key,
    cwd: session.cwd,
    command: [...session.command],
    cols: session.cols,
    rows: session.rows,
    title: session.title,
    totalBytes: session.totalBytes,
    exit: session.exit,
    ringB64: ring.subarray(session.ringModes ? replayStart(session.ringModes, ring) : 0).toString("base64"),
    ...(session.ringModes ? { ringModes: session.ringModes.modes } : {}),
    ...(session.evicted ? { evicted: true } : {}),
    updatedAt: now.toISOString(),
  }
}

export function thawRing(
  record: FrozenPtySession,
  cap: number,
): { chunks: Buffer[]; bytes: number; ringModes: TerminalModeTrack } | null {
  let ring: Buffer
  try {
    ring = Buffer.from(record.ringB64, "base64")
  } catch {
    return null
  }
  const cut = Math.max(0, ring.byteLength - cap)
  const trimmed = ring.subarray(cut)
  const ringModes = freshModeTrack(normalizeTerminalModes(record.ringModes))
  if (cut > 0) scanTerminalModes(ringModes, ring.subarray(0, cut).toString("latin1"))
  return { chunks: trimmed.byteLength > 0 ? [trimmed] : [], bytes: trimmed.byteLength, ringModes }
}

export function thawSession(record: FrozenPtySession, cap: number): PtySessionState | null {
  const ring = thawRing(record, cap)
  if (!ring) return null
  const modes = freshModeTrack({ ...ring.ringModes.modes })
  for (const chunk of ring.chunks) scanTerminalModes(modes, chunk.toString("latin1"))
  return {
    key: record.key,
    generation: randomUUID(),
    cwd: record.cwd,
    proc: null,
    alive: false,
    chunks: [...ring.chunks],
    bytes: ring.bytes,
    totalBytes: Math.max(record.totalBytes, ring.bytes),
    lastActiveAt: updatedAtMs(record),
    cols: record.cols,
    rows: record.rows,
    command: record.command,
    title: record.title,
    titleCarry: "",
    titleDecoder: new StringDecoder("utf8"),
    colorQueryCarry: "",
    defaultColors: DEFAULT_TERMINAL_COLORS,
    modes,
    ringModes: ring.ringModes,
    kitty: new KittyTransmits(),
    sinks: new Map(),
    emulatorSinks: new Set(),
    parked: false,
    parkedScreenBytes: 0,
    exit: record.exit,
    restored: record.exit === null,
    evicted: record.exit === null && record.evicted === true,
    lastFreezeAtMs: 0,
  }
}

function recordFile(dir: string, key: string): string {
  return join(dir, `${encodeURIComponent(key)}.json`)
}

function parseRecord(raw: string): FrozenPtySession | null {
  try {
    const parsed = JSON.parse(raw) as FrozenPtySession
    if (parsed?.v !== FREEZE_VERSION) return null
    if (typeof parsed.key !== "string" || parsed.key.length === 0) return null
    if (parsed.key.startsWith("::")) return null
    if (typeof parsed.cwd !== "string" || !Array.isArray(parsed.command)) return null
    if (typeof parsed.ringB64 !== "string" || typeof parsed.totalBytes !== "number") return null
    return parsed
  } catch {
    return null
  }
}

export const FREEZE_TTL_MS = 14 * 24 * 60 * 60 * 1000

export const FREEZE_RESTORE_MAX_BYTES = 64 * 1024 * 1024

export interface FreezeLoadSummary {
  readonly restored: number
  readonly bytesRead: number
  readonly deferred: number
  readonly expired: number
  readonly unreadable: number
}

function updatedAtMs(record: FrozenPtySession): number {
  const t = Date.parse(record.updatedAt)
  return Number.isFinite(t) ? t : 0
}

export function loadFrozenSessions(
  dir = defaultPtyFreezeDir(),
  now = Date.now(),
  report?: (summary: FreezeLoadSummary) => void,
): FrozenPtySession[] {
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return []
  }
  const entries: Array<{ name: string; size: number; mtimeMs: number }> = []
  for (const name of names) {
    if (!name.endsWith(".json")) continue
    try {
      const st = statSync(join(dir, name))
      entries.push({ name, size: st.size, mtimeMs: st.mtimeMs })
    } catch {}
  }
  entries.sort((a, b) => b.mtimeMs - a.mtimeMs)

  const kept: FrozenPtySession[] = []
  const stale: string[] = []
  let bytesRead = 0
  let deferred = 0
  let unreadable = 0
  for (const entry of entries) {
    if (now - entry.mtimeMs > FREEZE_TTL_MS) {
      stale.push(entry.name)
      continue
    }
    if (bytesRead + entry.size > FREEZE_RESTORE_MAX_BYTES && kept.length > 0) {
      deferred++
      continue
    }
    let record: FrozenPtySession | null = null
    try {
      record = parseRecord(readFileSync(join(dir, entry.name), "utf8"))
    } catch {}
    bytesRead += entry.size
    if (!record) {
      unreadable++
      continue
    }
    if (now - updatedAtMs(record) > FREEZE_TTL_MS) stale.push(entry.name)
    else kept.push(record)
  }
  for (const name of stale) {
    try {
      rmSync(join(dir, name), { force: true })
    } catch {}
  }
  kept.sort((a, b) => updatedAtMs(b) - updatedAtMs(a))
  report?.({ restored: kept.length, bytesRead, deferred, expired: stale.length, unreadable })
  return kept
}

export function tightenExistingPermissions(dir: string): void {
  tightenDirPermissionsSync(dir)
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return
  }
  for (const name of names) {
    if (name.endsWith(".json")) tightenFilePermissionsSync(join(dir, name))
  }
}

interface KeyWriteState {
  gen: number
  inFlight: boolean
  pending: FrozenPtySession | null
}

export function fileFreezeSink(dir = defaultPtyFreezeDir()): PtyFreezeSink {
  tightenExistingPermissions(dir)
  let dirEnsured = false
  const states = new Map<string, KeyWriteState>()
  const stateOf = (key: string): KeyWriteState => {
    let state = states.get(key)
    if (!state) {
      state = { gen: 0, inFlight: false, pending: null }
      states.set(key, state)
    }
    return state
  }

  const pump = (key: string, state: KeyWriteState): void => {
    state.inFlight = true
    void (async () => {
      try {
        while (state.pending) {
          const next = state.pending
          const gen = state.gen
          state.pending = null
          if (!dirEnsured) {
            await mkdir(dir, { recursive: true, mode: OWNER_ONLY_DIR_MODE })
            dirEnsured = true
          }
          const target = recordFile(dir, next.key)
          const staging = `${target}.${process.pid}.${gen}.tmp`
          const payload = JSON.stringify(next)
          if (state.gen !== gen) continue
          let staged = true
          try {
            await writeFile(staging, payload, { encoding: "utf8", mode: OWNER_ONLY_FILE_MODE })
            if (state.gen !== gen) continue
            renameSync(staging, target)
            staged = false
          } finally {
            if (staged) rmSync(staging, { force: true })
          }
        }
      } catch {
        dirEnsured = false
      } finally {
        state.inFlight = false
        if (state.pending) pump(key, state)
        else states.delete(key)
      }
    })()
  }

  return {
    save(record) {
      const state = states.get(record.key)
      if (state) {
        state.gen++
        state.pending = null
      }
      try {
        if (!dirEnsured) {
          mkdirSync(dir, { recursive: true, mode: OWNER_ONLY_DIR_MODE })
          dirEnsured = true
        }
        const target = recordFile(dir, record.key)
        const staging = `${target}.${process.pid}.tmp`
        let staged = true
        try {
          writeFileSync(staging, JSON.stringify(record), { encoding: "utf8", mode: OWNER_ONLY_FILE_MODE })
          renameSync(staging, target)
          staged = false
        } finally {
          if (staged) rmSync(staging, { force: true })
        }
      } catch {
        dirEnsured = false
      }
    },
    saveAsync(record) {
      const state = stateOf(record.key)
      state.gen++
      state.pending = record
      if (!state.inFlight) pump(record.key, state)
    },
    drop(key) {
      const state = states.get(key)
      if (state) {
        state.gen++
        state.pending = null
      }
      try {
        rmSync(recordFile(dir, key), { force: true })
      } catch {}
    },
  }
}

export function clearFrozenSessions(dir = defaultPtyFreezeDir()): void {
  try {
    rmSync(dir, { recursive: true, force: true })
  } catch {}
}
