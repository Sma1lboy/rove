import { randomUUID } from "node:crypto"
import { readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import { LockfileError, acquireSync, releaseSync } from "../infra/lockfile.ts"
import { OWNER_ONLY_FILE_MODE } from "../infra/owner-only.ts"
import { defaultPtyExitsPath } from "../infra/paths.ts"
import { stripTerminalControls, terminalRows } from "../tasks/terminal-rows.ts"
import type { PtyCloseReason, PtySessionEndInfo } from "./pty-observability.ts"

export type PtyExitLayer = "pty" | "engine"

export type PtyExitReason = PtyCloseReason | "external-signal" | "engine-crash" | "engine-exit" | "unknown"

export interface PtyExitRecord {
  readonly key: string
  readonly pid: number | null
  readonly code: number | null
  readonly signal: string | null
  readonly at: string
  readonly tail: readonly string[]
  readonly layer?: PtyExitLayer
  readonly reason?: PtyExitReason
  readonly vendor?: string
  readonly parentAlive?: boolean
  readonly atApproximate?: true
  readonly atStart?: true
}

const MAX_PER_KIND = 50
const TAIL_LINES = 40
const TAIL_LINE_CHARS = 500

export function plainTail(raw: string, cols?: number): string[] {
  const lines = terminalRows(raw, { cols, maxLineChars: TAIL_LINE_CHARS })
  while (lines.length > 0 && (lines[lines.length - 1] ?? "").trim() === "") lines.pop()
  return lines.slice(-TAIL_LINES)
}

export function engineExitCodeFromTail(tail: readonly string[]): number | null {
  for (let i = tail.length - 1; i >= 0; i--) {
    const m = ENGINE_EXIT_BANNER.exec(tail[i] ?? "")
    if (m?.[1]) return Number.parseInt(m[1], 10)
  }
  return null
}

const WRAPPER_BANNER_ROW =
  /^\s*(?:⚠\s*)?Engine exited \(code (\d+)\)\. (?:Check Settings|It was stopped|The lines above say why)/

export function wrapperBannerCodeFromTail(tail: readonly string[]): number | null {
  for (let i = tail.length - 1; i >= 0; i--) {
    const m = WRAPPER_BANNER_ROW.exec(tail[i] ?? "")
    if (m?.[1]) return Number.parseInt(m[1], 10)
  }
  return null
}

export const ENGINE_STOP_CODES: readonly number[] = [129, 130, 137, 143]

function exitReason(code: number | null, signal: string | null): PtyExitReason {
  if (signal || (code !== null && ENGINE_STOP_CODES.includes(code))) return "external-signal"
  if (code === null) return "unknown"
  return code === 0 ? "engine-exit" : "engine-crash"
}

export function requestedExit(record: PtyExitRecord): boolean {
  return record.reason === "rove-update" || record.reason === "owner-stop" || record.reason === "rove-replace"
}

export const ENGINE_EXIT_BANNER = /Engine exited \(code (\d+)\)/

export interface PtyExitStoreRead {
  readonly records: Record<string, PtyExitRecord>
  readonly status: "ok" | "absent" | "unparsable" | "unreadable"
  readonly readable: boolean
}

function healTails(records: Record<string, PtyExitRecord>): Record<string, PtyExitRecord> {
  const out: Record<string, PtyExitRecord> = {}
  for (const [key, record] of Object.entries(records)) {
    const tail = record?.tail
    out[key] = Array.isArray(tail)
      ? { ...record, tail: tail.map((line) => stripTerminalControls(String(line))) }
      : record
  }
  return out
}

export function compareByExitAtDesc(a: PtyExitRecord, b: PtyExitRecord): number {
  if (a.at === b.at) return 0
  return a.at < b.at ? 1 : -1
}

let exitStoreCache: {
  readonly path: string
  readonly ino: bigint
  readonly mtimeNs: bigint
  readonly size: bigint
  readonly records: Readonly<Record<string, PtyExitRecord>>
} | null = null

export function readPtyExitStore(path = defaultPtyExitsPath()): PtyExitStoreRead {
  const read = (status: PtyExitStoreRead["status"], records: Record<string, PtyExitRecord> = {}): PtyExitStoreRead => ({
    records,
    status,
    readable: status === "ok" || status === "absent",
  })
  let st: { ino: bigint; mtimeNs: bigint; size: bigint }
  try {
    st = statSync(path, { bigint: true })
  } catch (err) {
    if (exitStoreCache?.path === path) exitStoreCache = null
    return read((err as NodeJS.ErrnoException).code === "ENOENT" ? "absent" : "unreadable")
  }
  if (
    exitStoreCache &&
    exitStoreCache.path === path &&
    exitStoreCache.ino === st.ino &&
    exitStoreCache.mtimeNs === st.mtimeNs &&
    exitStoreCache.size === st.size
  ) {
    return read("ok", { ...exitStoreCache.records })
  }
  let raw: string
  try {
    raw = readFileSync(path, "utf8")
  } catch (err) {
    if (exitStoreCache?.path === path) exitStoreCache = null
    return read((err as NodeJS.ErrnoException).code === "ENOENT" ? "absent" : "unreadable")
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return read("unparsable")
    const healed = healTails(parsed as Record<string, PtyExitRecord>)
    exitStoreCache = { path, ino: st.ino, mtimeNs: st.mtimeNs, size: st.size, records: healed }
    return read("ok", { ...healed })
  } catch {
    return read("unparsable")
  }
}

export function readPtyExitRecords(path = defaultPtyExitsPath()): Record<string, PtyExitRecord> {
  return readPtyExitStore(path).records
}

export function recordPtyExit(info: PtySessionEndInfo, path = defaultPtyExitsPath()): void {
  if (info.key.startsWith("::")) return
  if (!info.reason && info.exit.code === 0 && info.exit.signal === null) return
  const tail = info.reason ? [] : plainTail(info.tail, info.cols)
  const code = info.exit.code ?? engineExitCodeFromTail(tail)
  writeRecord(
    info.reason ? `${info.key}#closed` : info.key,
    {
      key: info.key,
      pid: info.pid,
      reason: info.reason ?? exitReason(code, info.exit.signal),
      code,
      signal: info.exit.signal,
      at: info.exit.at,
      tail,
      layer: "pty",
    },
    path,
  )
}

export interface EngineExitInfo {
  readonly key: string
  readonly vendor?: string
  readonly pid: number | null
  readonly at: string
  readonly tail: string
  readonly cols?: number
  readonly atApproximate?: true
  readonly atStart?: true
}

export function recordEngineExit(info: EngineExitInfo, path = defaultPtyExitsPath()): void {
  if (info.key.startsWith("::")) return
  const tail = plainTail(info.tail, info.cols)
  const code = engineExitCodeFromTail(tail)
  writeRecord(
    `${info.key}#engine`,
    {
      key: info.key,
      pid: info.pid,
      code,
      reason: exitReason(code, null),
      signal: null,
      at: info.at,
      tail,
      layer: "engine",
      ...(info.vendor ? { vendor: info.vendor } : {}),
      ...(info.atApproximate ? { atApproximate: true as const } : {}),
      ...(info.atStart ? { atStart: true as const } : {}),
      parentAlive: true,
    },
    path,
  )
}

export function forgetPtyExit(key: string, path = defaultPtyExitsPath()): void {
  const keys = [key, `${key}#engine`]
  const { records } = readPtyExitStore(path)
  if (!keys.some((k) => k in records)) return
  editRecords(path, (all) => {
    for (const k of keys) delete all[k]
  })
}

function writeRecord(storeKey: string, record: PtyExitRecord, path: string): void {
  editRecords(path, (records) => {
    records[storeKey] = record
  })
}

function editRecords(path: string, edit: (records: Record<string, PtyExitRecord>) => void): void {
  const lockPath = `${path}.lock`
  let token: string | null = null
  try {
    token = acquireSync(lockPath)
  } catch (err) {
    if (!(err instanceof LockfileError)) throw err
  }
  try {
    const store = readPtyExitStore(path)
    if (store.status === "unreadable")
      throw new Error(`pty-exits store is unreadable (${path}) — refusing to overwrite it`)
    const records = store.records
    edit(records)
    let requested = 0
    let diagnostics = 0
    const newest = Object.entries(records)
      .sort(([, a], [, b]) => compareByExitAtDesc(a, b))
      .filter(([, record]) => (requestedExit(record) ? ++requested : ++diagnostics) <= MAX_PER_KIND)
    const tmp = `${path}.tmp-${process.pid}-${randomUUID()}`
    writeFileSync(tmp, JSON.stringify(Object.fromEntries(newest), null, 2), {
      encoding: "utf8",
      mode: OWNER_ONLY_FILE_MODE,
    })
    renameSync(tmp, path)
    if (exitStoreCache?.path === path) exitStoreCache = null
  } finally {
    if (token) releaseSync(lockPath, token)
  }
}
