import { appendFileSync, readFileSync } from "node:fs"
import { homeDir } from "@sma1lboy/rove-core/env.ts"
import { isForeignDaemonHome } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { formatDaemonInfo } from "@sma1lboy/rove-daemon/daemon/infra/crash-log.ts"
import { defaultDaemonLogPath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"

const PTY_MARKER = "ROVE_TERMINAL_PTY=1"
const HOME_VARS = ["ROVE_TERMINAL_PTY_HOME", "ROVE_HOME_DIR", "HOME"]

type EnvLookup = (name: string) => string | undefined

function environLookup(environ: string): EnvLookup {
  const vars = environ.split("\0")
  return (name) => vars.find((entry) => entry.startsWith(`${name}=`))?.slice(name.length + 1)
}

function psEnvLookup(line: string): EnvLookup {
  return (name) =>
    [...line.matchAll(new RegExp(`\\s${name}=(.*?)(?=\\s[A-Za-z_][A-Za-z0-9_]*=|\\s*$)`, "g"))].at(-1)?.[1]
}

function fromAnotherHome(lookup: EnvLookup): boolean {
  return isForeignDaemonHome(HOME_VARS.map(lookup).find(Boolean), homeDir())
}

export interface PsRow {
  readonly pid: number
  readonly ppid: number
  readonly pgid: number
  readonly etime: string
  readonly rssKb: number
  readonly command: string
}

export interface Orphan extends PsRow {
  readonly pgid: number
}

interface ProbeResult {
  readonly code: number
  readonly stdout: string
}

type ProbeRunner = (argv: readonly string[]) => Promise<ProbeResult>

export interface OrphanProbeDeps {
  readonly run?: ProbeRunner
  readonly platform?: string
  readonly readEnviron?: (pid: number) => string
}

const run: ProbeRunner = async (argv) => {
  try {
    const proc = Bun.spawn([...argv], { stdin: "ignore", stdout: "pipe", stderr: "ignore" })
    const [stdout, code] = await Promise.all([new Response(proc.stdout).text().catch(() => ""), proc.exited])
    return { code, stdout }
  } catch {
    return { code: 127, stdout: "" }
  }
}

export function parsePsRows(output: string): PsRow[] {
  const rows: PsRow[] = []
  for (const line of output.split("\n")) {
    const parts = line.trim().split(/\s+/)
    if (parts.length < 6) continue
    const [pid, ppid, pgid] = [parts[0], parts[1], parts[2]].map((value) => Number.parseInt(value ?? "", 10))
    const rssKb = Number.parseInt(parts[4] ?? "", 10)
    if (!Number.isFinite(pid) || !Number.isFinite(ppid) || !Number.isFinite(pgid) || !Number.isFinite(rssKb)) continue
    rows.push({ pid, ppid, pgid, etime: parts[3] ?? "", rssKb, command: parts.slice(5).join(" ") })
  }
  return rows
}

function pidAlive(pid: number, rows: readonly PsRow[]): boolean {
  return rows.some((row) => row.pid === pid)
}

export function orphanCandidates(
  rows: readonly PsRow[],
  selfPgid: number,
  liveSessionPids: ReadonlySet<number>,
): PsRow[] {
  return rows.filter(
    (row) => row.ppid === 1 && row.pgid !== selfPgid && !liveSessionPids.has(row.pgid) && !pidAlive(row.pgid, rows),
  )
}

export interface MarkedPidsResult {
  readonly marked: Set<number>
  readonly failed: string | null
}

export async function markedPids(pids: readonly number[], deps: OrphanProbeDeps = {}): Promise<MarkedPidsResult> {
  const runProbe = deps.run ?? run
  const readEnviron = deps.readEnviron ?? ((pid: number) => readFileSync(`/proc/${pid}/environ`, "utf8"))
  const marked = new Set<number>()
  if (pids.length === 0) return { marked, failed: null }
  if ((deps.platform ?? process.platform) === "linux") {
    let refused: string | null = null
    for (const pid of pids) {
      try {
        const environ = readEnviron(pid)
        if (environ.split("\0").includes(PTY_MARKER) && !fromAnotherHome(environLookup(environ))) marked.add(pid)
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code
        if (code !== "ENOENT" && code !== "ESRCH") refused ??= `/proc/${pid}/environ: ${code ?? "unreadable"}`
      }
    }
    return { marked, failed: refused }
  }
  const result = await runProbe(["ps", "eww", "-o", "pid=,command=", "-p", pids.join(",")])
  if (result.code !== 0) return { marked, failed: `ps eww exited ${result.code}` }
  const marker = new RegExp(`(^|\\s)${PTY_MARKER}(\\s|$)`)
  for (const line of result.stdout.split("\n")) {
    const pid = Number.parseInt(line.trim().split(/\s+/)[0] ?? "", 10)
    if (Number.isFinite(pid) && marker.test(line) && !fromAnotherHome(psEnvLookup(line))) marked.add(pid)
  }
  return { marked, failed: null }
}

async function ownPgid(runProbe: ProbeRunner): Promise<number> {
  const result = await runProbe(["ps", "-o", "pgid=", "-p", String(process.pid)])
  const pgid = Number.parseInt(result.stdout.trim(), 10)
  return Number.isFinite(pgid) ? pgid : -1
}

export async function collectOrphans(
  liveSessionPids: ReadonlySet<number>,
  deps: OrphanProbeDeps = {},
): Promise<{ orphans: Orphan[]; error: string | null }> {
  const runProbe = deps.run ?? run
  if ((deps.platform ?? process.platform) === "win32") return { orphans: [], error: null }
  const ps = await runProbe(["ps", "-A", "-o", "pid=,ppid=,pgid=,etime=,rss=,command="])
  if (ps.code !== 0) return { orphans: [], error: `could not read the process table — ps exited ${ps.code}` }
  const rows = parsePsRows(ps.stdout)
  const candidates = orphanCandidates(rows, await ownPgid(runProbe), liveSessionPids)
  const { marked, failed } = await markedPids(
    candidates.map((row) => row.pid),
    deps,
  )
  if (failed) return { orphans: [], error: `could not read process environments — ${failed}` }
  return { orphans: candidates.filter((row) => marked.has(row.pid)), error: null }
}

function formatMb(rssKb: number): string {
  return `${(rssKb / 1024).toFixed(0)} MB`
}

export function orphanDoctorLines(
  orphans: readonly Orphan[],
  error: string | null,
  cliName: string,
  killing = false,
): string[] {
  if (error) return [`orphans: ✗ ${error}`]
  if (orphans.length === 0) return ["orphans: ✓ none — no processes left behind by a dead PTY session"]
  const totalMb = orphans.reduce((sum, row) => sum + row.rssKb, 0) / 1024
  const lines = [
    `orphans: ⚠ ${orphans.length} process(es) outlived the PTY session that spawned them (${totalMb.toFixed(0)} MB RSS)`,
    "         each is reparented to init, carries Rove's PTY marker, and its process",
    "         group leader is gone — no live task owns them",
  ]
  for (const row of [...orphans].sort((a, b) => b.rssKb - a.rssKb)) {
    lines.push(
      `         pid ${row.pid} (group ${row.pgid}) up ${row.etime}, ${formatMb(row.rssKb)}: ${row.command.slice(0, 90)}`,
    )
  }
  if (!killing) {
    lines.push(
      `         → \`${cliName} doctor --kill-orphans\` ends those process groups (SIGTERM, then SIGKILL)`,
      "         read the list first: something you backgrounded from a Rove terminal and then",
      "         closed the tab on looks exactly like a leak, and doctor cannot tell them apart",
    )
  }
  return lines
}

const GROUP_EXIT_GRACE_MS = 2_000
const GROUP_POLL_MS = 100

function logOrphanKill(pgid: number, signal: NodeJS.Signals, logPath: string = defaultDaemonLogPath()): void {
  try {
    appendFileSync(logPath, formatDaemonInfo("doctor-kill-orphans", `${signal} process group ${pgid}`))
  } catch {}
}

function groupAlive(pgid: number): boolean {
  try {
    process.kill(-pgid, 0)
    return true
  } catch (err) {
    return (err as NodeJS.ErrnoException).code !== "ESRCH"
  }
}

export async function killOrphanGroups(orphans: readonly Orphan[]): Promise<{ groups: number[]; survivors: number[] }> {
  const groups = [...new Set(orphans.map((row) => row.pgid))]
  for (const pgid of groups) {
    try {
      process.kill(-pgid, "SIGTERM")
      logOrphanKill(pgid, "SIGTERM")
    } catch {}
  }
  const deadline = Date.now() + GROUP_EXIT_GRACE_MS
  let survivors = groups.filter(groupAlive)
  while (survivors.length > 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, GROUP_POLL_MS))
    survivors = survivors.filter(groupAlive)
  }
  for (const pgid of survivors) {
    try {
      process.kill(-pgid, "SIGKILL")
      logOrphanKill(pgid, "SIGKILL")
    } catch {}
  }
  await new Promise((resolve) => setTimeout(resolve, GROUP_POLL_MS))
  return { groups, survivors: survivors.filter(groupAlive) }
}
