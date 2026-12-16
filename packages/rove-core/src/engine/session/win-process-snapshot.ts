import { existsSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { type ProcRow, PsProbeUnavailableError, serializeProcRows } from "./process-rows.ts"

const WIN_PROCESS_LIST_COMMAND =
  "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; " +
  "Get-CimInstance -ClassName Win32_Process -Property ProcessId,ParentProcessId,CommandLine,Name,CreationDate | " +
  "Sort-Object CreationDate | " +
  "ForEach-Object { $c = $_.CommandLine; if (-not $c) { $c = $_.Name }; " +
  "\"$($_.ProcessId) $($_.ParentProcessId) $($c -replace '[\\r\\n\\t]+', ' ')\" }"

function winBasename(path: string): string {
  const parts = path.split(/[\\/]+/)
  return parts[parts.length - 1] || path
}

export function normalizeWindowsArgs(commandLine: string): string {
  const line = commandLine.trim()
  if (!line) return ""
  if (line.startsWith('"')) {
    const end = line.indexOf('"', 1)
    if (end === -1) return winBasename(line.slice(1))
    return `${winBasename(line.slice(1, end))}${line.slice(end + 1)}`
  }
  const space = line.search(/\s/)
  if (space === -1) return winBasename(line)
  return `${winBasename(line.slice(0, space))}${line.slice(space)}`
}

export function parseWinProcessList(text: string): ProcRow[] {
  const rows: ProcRow[] = []
  for (const line of text.split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S.*?)\s*$/.exec(line)
    if (m) rows.push({ pid: Number(m[1]), ppid: Number(m[2]), args: normalizeWindowsArgs(m[3]) })
  }
  return rows
}

export function repairConsoleParentage(
  rows: readonly ProcRow[],
  cohorts: ReadonlyMap<number, readonly number[] | null>,
): ProcRow[] {
  const byPid = new Map(rows.map((r) => [r.pid, r]))
  const reparent = new Map<number, number>()
  for (const [anchor, members] of cohorts) {
    if (!members || !byPid.has(anchor)) continue
    const cohort = new Set(members.filter((pid) => byPid.has(pid)))
    const root = cohortRoot(rows, byPid, cohort, anchor)
    if (root === undefined) continue
    for (const pid of cohort) {
      if (pid === root || reparent.has(pid)) continue
      const row = byPid.get(pid)
      if (!row || cohort.has(row.ppid)) continue
      reparent.set(pid, root)
    }
  }
  if (reparent.size === 0) return [...rows]
  return rows.map((row) => {
    const ppid = reparent.get(row.pid)
    return ppid === undefined || ppid === row.ppid ? row : { ...row, ppid }
  })
}

function cohortRoot(
  rows: readonly ProcRow[],
  byPid: ReadonlyMap<number, ProcRow>,
  cohort: ReadonlySet<number>,
  anchor: number,
): number | undefined {
  const anchorRow = byPid.get(anchor)
  if (anchorRow && !cohort.has(anchorRow.ppid)) return anchor
  let orphanRoot: number | undefined
  for (const row of rows) {
    if (!cohort.has(row.pid) || cohort.has(row.ppid)) continue
    if (byPid.has(row.ppid)) return row.pid
    orphanRoot ??= row.pid
  }
  return orphanRoot
}

export interface WinProcessProbe {
  processList(): Promise<string>
  consoleCohorts(anchors: readonly number[]): Promise<ReadonlyMap<number, readonly number[] | null>>
}

function powershellPath(): string {
  const root = process.env.SystemRoot || process.env.windir || "C:\\Windows"
  const absolute = join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
  return existsSync(absolute) ? absolute : "powershell.exe"
}

export const WIN_PROBE_TIMEOUT_MS = 10_000

async function capture(cmd: readonly string[], what: string, deadline: number): Promise<string> {
  const remaining = deadline - Date.now()
  if (remaining <= 0) throw new PsProbeUnavailableError(`${what} had no time left in the probe budget`)
  const proc = Bun.spawn(cmd as string[], { stdout: "pipe", stderr: "pipe" })
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    try {
      proc.kill()
    } catch {}
  }, remaining)
  try {
    const [out, err, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ])
    if (timedOut) throw new PsProbeUnavailableError(`${what} did not answer within ${remaining}ms`)
    if (code !== 0)
      throw new PsProbeUnavailableError(`${what} exited ${code}: ${err.trim().slice(0, 200) || "no output"}`)
    return out
  } catch (err) {
    if (err instanceof PsProbeUnavailableError) throw err
    throw new PsProbeUnavailableError(`${what} failed: ${err instanceof Error ? err.message : String(err)}`)
  } finally {
    clearTimeout(timer)
  }
}

function consoleListAddonPath(): string {
  let pkg: string
  try {
    pkg = dirname(createRequire(import.meta.url).resolve("node-pty/package.json"))
  } catch (err) {
    throw new PsProbeUnavailableError(`node-pty is not resolvable: ${err instanceof Error ? err.message : String(err)}`)
  }
  const candidates = [
    join(pkg, "prebuilds", `${process.platform}-${process.arch}`, "conpty_console_list.node"),
    join(pkg, "build", "Release", "conpty_console_list.node"),
    join(pkg, "build", "Debug", "conpty_console_list.node"),
  ]
  const found = candidates.find((c) => existsSync(c))
  if (!found) throw new PsProbeUnavailableError(`node-pty ships no conpty_console_list addon for ${process.arch}`)
  return found
}

function agentScript(addon: string, anchors: readonly number[]): string {
  return `const native = require(${JSON.stringify(addon)})
const lists = {}
for (const pid of ${JSON.stringify([...anchors])}) {
  try { lists[pid] = Array.from(native.getConsoleProcessList(pid)) } catch { lists[pid] = null }
}
process.stdout.write(JSON.stringify({ self: process.pid, lists }))`
}

function parseCohorts(json: string, anchors: readonly number[]): ReadonlyMap<number, readonly number[] | null> {
  const parsed = JSON.parse(json) as { self?: number; lists?: Record<string, number[] | null> }
  const self = typeof parsed.self === "number" ? parsed.self : -1
  const out = new Map<number, readonly number[] | null>()
  for (const anchor of anchors) {
    const list = parsed.lists?.[String(anchor)]
    out.set(anchor, Array.isArray(list) ? list.filter((pid) => pid > 0 && pid !== self) : null)
  }
  return out
}

export function defaultWinProcessProbe(budgetMs: number = WIN_PROBE_TIMEOUT_MS): WinProcessProbe {
  const deadline = Date.now() + budgetMs
  return {
    processList: () =>
      capture(
        [powershellPath(), "-NoProfile", "-NonInteractive", "-NoLogo", "-Command", WIN_PROCESS_LIST_COMMAND],
        "Get-CimInstance Win32_Process",
        deadline,
      ),
    consoleCohorts: async (anchors) => {
      const script = agentScript(consoleListAddonPath(), anchors)
      const json = await capture([process.execPath, "-e", script], "console process list", deadline)
      return parseCohorts(json, anchors)
    },
  }
}

export async function winProcessSnapshot(anchors: readonly number[], probe: WinProcessProbe): Promise<string> {
  const rows = parseWinProcessList(await probe.processList())
  if (rows.length === 0) throw new PsProbeUnavailableError("Win32_Process returned no rows")
  if (anchors.length === 0) return serializeProcRows(rows)
  return serializeProcRows(repairConsoleParentage(rows, await probe.consoleCohorts(anchors)))
}
