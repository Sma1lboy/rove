import { basename } from "node:path"
import { recordSpawn } from "@sma1lboy/rove-core/lib/node/process/spawn-profile.ts"
import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { ACP_BRIDGE_SUBCOMMAND, ACP_PROTOCOL } from "../adapters/acp-local/adapter.ts"
import { engineSpec, identifiableEngineIds } from "../core/engine-spec.ts"
import { MAGPIE_ENGINE } from "../core/magpie.ts"
import { HEADLESS_SUBCOMMAND } from "../headless/live.ts"
import { type ProcRow, PsProbeUnavailableError, isUnreadable } from "./process-rows.ts"

export { type ProcRow, PsProbeUnavailableError } from "./process-rows.ts"

export type ForegroundEngine = {
  readonly vendor: VendorId
  readonly argv: string
  readonly pid: number
}

const WRAPPERS = /^(?:node|bun|npx|deno|sh|zsh|bash|env|script|ruby|perl|python[\d.]*)$/i

function binaryName(token: string): string {
  return basename(token).replace(/\.(exe|js|mjs|cjs)$/, "")
}

function executableNameFromArgv(argv: readonly string[]): string | null {
  for (const token of argv.slice(0, 8)) {
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(token)) continue
    const name = binaryName(token)
    if (WRAPPERS.test(name)) continue
    return name || null
  }
  return null
}

export function vendorFromArgv(commandLine: string): VendorId | null {
  const name = executableNameFromArgv(commandLine.trim().split(/\s+/))
  if (!name) return null
  return (
    identifiableEngineIds().find((v) => {
      const entry = engineSpec(v)
      return entry.defaultCommand[0] === name || entry.processNames?.includes(name) === true
    }) ?? null
  )
}

export function parsePsSnapshot(text: string): ProcRow[] {
  const rows: ProcRow[] = []
  for (const line of text.split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S.*)$/.exec(line)
    if (m) rows.push({ pid: Number(m[1]), ppid: Number(m[2]), args: m[3] })
  }
  return rows
}

function childrenIndex(rows: readonly ProcRow[]): Map<number, ProcRow[]> {
  const kids = new Map<number, ProcRow[]>()
  for (const row of rows) {
    const list = kids.get(row.ppid)
    if (list) list.push(row)
    else kids.set(row.ppid, [row])
  }
  return kids
}

export function hasAncestor(rows: readonly ProcRow[], pid: number, ancestorPid: number): boolean {
  const parents = new Map(rows.map((r) => [r.pid, r.ppid]))
  let cur = pid
  for (let hops = 0; hops <= rows.length; hops++) {
    if (cur === ancestorPid) return true
    const next = parents.get(cur)
    if (next === undefined || next <= 1) return false
    cur = next
  }
  return false
}

function customEngineBinaries(): ReadonlyMap<string, VendorId> {
  const state = loadStateFile()
  const ids = state.customEngineIds
  const out = new Map<string, VendorId>()
  if (!Array.isArray(ids)) return out
  for (const id of ids) {
    if (typeof id !== "string" || id.trim().length === 0) continue
    const command = state[`engineCommand.${id}`]
    const argv = typeof command === "string" && command.trim().length > 0 ? command.trim().split(/\s+/) : [id]
    const name = executableNameFromArgv(argv)
    if (name) out.set(name, id)
  }
  return out
}

function findDescendant<T>(rows: readonly ProcRow[], rootPid: number, pick: (row: ProcRow) => T | null): T | null {
  const kids = childrenIndex(rows)
  const queue = [...(kids.get(rootPid) ?? [])]
  const visited = new Set<number>()
  while (queue.length > 0) {
    const row = queue.shift()
    if (!row) break
    if (visited.has(row.pid)) continue
    visited.add(row.pid)
    const hit = pick(row)
    if (hit !== null) return hit
    queue.push(...(kids.get(row.pid) ?? []))
  }
  return null
}

function walkDescendants(
  rows: readonly ProcRow[],
  rootPid: number,
  identify: (args: string) => VendorId | null,
): ForegroundEngine | null {
  return findDescendant(rows, rootPid, (row) => {
    const vendor = identify(row.args)
    return vendor ? { vendor, argv: row.args, pid: row.pid } : null
  })
}

export function foregroundEngineIn(rows: readonly ProcRow[], rootPid: number): ForegroundEngine | null {
  const acpBridge = walkDescendants(rows, rootPid, (args) =>
    args.trim().split(/\s+/).includes(ACP_BRIDGE_SUBCOMMAND) ? ACP_PROTOCOL : null,
  )
  if (acpBridge) return acpBridge
  const builtin = walkDescendants(rows, rootPid, vendorFromArgv)
  if (builtin) return builtin
  const custom = customEngineBinaries()
  if (custom.size > 0) {
    const matched = walkDescendants(
      rows,
      rootPid,
      (args) => custom.get(executableNameFromArgv(args.trim().split(/\s+/)) ?? "") ?? null,
    )
    if (matched) return matched
  }
  return walkDescendants(rows, rootPid, (args) => {
    const engine = SHELL.test(args) ? undefined : HEADLESS_HOST.exec(args)?.[1]
    return engine === MAGPIE_ENGINE ? "claude" : (engine ?? null)
  })
}

const SHELL = /^-?(?:\S*\/)?(?:ba|da|fi|k|z)?sh(?:\s|$)/
const HEADLESS_HOST = new RegExp(`\\s${HEADLESS_SUBCOMMAND}\\s+(\\S+)`)

export function engineProcessIn(
  rows: readonly ProcRow[],
  rootPid: number,
  extraLaunch?: string | readonly string[],
): boolean {
  if (foregroundEngineIn(rows, rootPid)) return true
  const expected = extraLaunch
    ? executableNameFromArgv(typeof extraLaunch === "string" ? [extraLaunch] : extraLaunch)
    : null
  if (!expected) return false
  return (
    findDescendant(rows, rootPid, (row) =>
      executableNameFromArgv(row.args.trim().split(/\s+/)) === expected ? true : null,
    ) === true
  )
}

export const engineUnknownIn = (
  rows: readonly ProcRow[],
  rootPid: number,
  extraLaunch?: string | readonly string[],
): boolean => isUnreadable(rows, rootPid) && !engineProcessIn(rows, rootPid, extraLaunch)

export type PsSnapshot = (anchors?: readonly number[]) => Promise<string>

export interface PsProcess {
  readonly text: Promise<string>
  kill(): void
}

export type PsSpawn = () => PsProcess

export const PS_PROBE_TIMEOUT_MS = 5_000

const PS_ROW_FIELDS = "pid=,ppid=,args="

const bunPsSpawn =
  (argv: readonly string[]): PsSpawn =>
  () => {
    recordSpawn("engine.foregroundWalk", [...argv])
    const proc = Bun.spawn([...argv], { stdout: "pipe", stderr: "ignore" })
    return { text: new Response(proc.stdout).text(), kill: () => proc.kill() }
  }

export function terminalScopedPsArgv(ttyColumn: string): string[] | null {
  const tty = ttyColumn.trim()
  return !tty || tty.startsWith("?") ? null : ["ps", "-t", tty, "-o", PS_ROW_FIELDS]
}

export async function psSnapshotWith(spawn: PsSpawn, timeoutMs = PS_PROBE_TIMEOUT_MS): Promise<string> {
  const text = await psTextWith(spawn, timeoutMs)
  if (parsePsSnapshot(text).length === 0) throw new PsProbeUnavailableError("ps returned no usable rows")
  return text
}

async function psTextWith(spawn: PsSpawn, timeoutMs: number): Promise<string> {
  const proc = spawn()
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      proc.text,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          try {
            proc.kill()
          } catch {}
          reject(new PsProbeUnavailableError(`ps did not answer within ${timeoutMs}ms`))
        }, timeoutMs)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export function shareInflight<T>(run: () => Promise<T>): () => Promise<T> {
  let inflight: Promise<T> | null = null
  return () => {
    inflight ??= run().finally(() => {
      inflight = null
    })
    return inflight
  }
}

const sharedPs = shareInflight(() => psSnapshotWith(bunPsSpawn(["ps", "-A", "-o", PS_ROW_FIELDS])))

async function terminalScopedPs(anchor: number): Promise<string | null> {
  const ttys = await psTextWith(bunPsSpawn(["ps", "-o", "tty=", "-p", String(anchor)]), PS_PROBE_TIMEOUT_MS)
  const argv = terminalScopedPsArgv(ttys)
  return argv ? psSnapshotWith(bunPsSpawn(argv)) : null
}

export const psSnapshot: PsSnapshot = async (anchors) => {
  if (process.platform !== "win32") {
    const [anchor, ...others] = new Set(anchors)
    if (anchor === undefined || others.length > 0) return sharedPs()
    return (await terminalScopedPs(anchor).catch(() => null)) ?? sharedPs()
  }
  const { defaultWinProcessProbe, winProcessSnapshot } = await import("./win-process-snapshot.ts")
  return winProcessSnapshot(anchors ?? [], defaultWinProcessProbe())
}

export async function foregroundEngine(
  rootPid: number,
  snapshot: PsSnapshot = psSnapshot,
): Promise<ForegroundEngine | null> {
  try {
    return foregroundEngineIn(parsePsSnapshot(await snapshot([rootPid])), rootPid)
  } catch {
    return null
  }
}
