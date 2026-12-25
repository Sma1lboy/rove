import { spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync } from "node:fs"

export type Group = "daemon" | "bridge" | "pty-host" | "engine hosts" | "fake engines" | "tui" | "browser"

export interface Row {
  readonly group: Group
  readonly cpuMs: number
  readonly childMs: number
  readonly rssKb: number
  readonly reads: number
  readonly writes: number
  readonly wakes: number
}
export type Sample = Map<number, Row>

const TICK_MS = 10

const read = (path: string): string => {
  try {
    return readFileSync(path, "utf8")
  } catch {
    return ""
  }
}
const pids = (): number[] => readdirSync("/proc").map(Number).filter(Number.isInteger)
const cmdOf = (pid: number): string => read(`/proc/${pid}/cmdline`).split("\0").join(" ").trim()
const field = (text: string, name: string): number => Number(new RegExp(`^${name}:?\\s+(\\d+)`, "m").exec(text)?.[1] ?? 0)

function parentOf(pid: number): number {
  const stat = read(`/proc/${pid}/stat`)
  return Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1] ?? 0)
}

function under(pid: number, ancestor: number): boolean {
  for (let at = pid, i = 0; at > 1 && i < 40; i++) {
    if (at === ancestor) return true
    at = parentOf(at)
  }
  return false
}

export interface Roots {
  readonly repo: string
  readonly self: number
  readonly bridge: number
  readonly tui: number | null
  readonly host: number | null
}

const runs = (cmd: string, repo: string, what: string): boolean => cmd.includes(`${repo}/packages/`) && cmd.includes(` ${what}`)

export const ptyHost = (repo: string): number | null => pids().find((p) => runs(cmdOf(p), repo, "pty-host")) ?? null

export function groupOf(pid: number, cmd: string, roots: Roots): Group | null {
  if (pid === roots.self) return null
  if (runs(cmd, roots.repo, "daemon start")) return "daemon"
  if (runs(cmd, roots.repo, "pty-host")) return "pty-host"
  if (under(pid, roots.bridge)) return "bridge"
  if (roots.tui && under(pid, roots.tui)) return /rove\.ts$/.test(cmd) ? "tui" : null
  if (/chrom|headless_shell/i.test(cmd) && under(pid, roots.self)) return "browser"
  if (roots.host && under(pid, roots.host)) return / _headless /.test(cmd) ? "engine hosts" : "fake engines"
  return null
}

export function sample(group: (pid: number, cmd: string) => Group | null): Sample {
  const rows: Sample = new Map()
  for (const pid of pids()) {
    const g = group(pid, cmdOf(pid))
    if (!g) continue
    const stat = read(`/proc/${pid}/stat`)
    const rest = stat.slice(stat.lastIndexOf(")") + 2).split(" ")
    const status = read(`/proc/${pid}/status`)
    const io = read(`/proc/${pid}/io`)
    let wakes = 0
    try {
      for (const task of readdirSync(`/proc/${pid}/task`)) wakes += field(read(`/proc/${pid}/task/${task}/status`), "voluntary_ctxt_switches")
    } catch {}
    rows.set(pid, {
      group: g,
      cpuMs: (Number(rest[11]) + Number(rest[12])) * TICK_MS,
      childMs: (Number(rest[13]) + Number(rest[14])) * TICK_MS,
      rssKb: field(status, "VmRSS"),
      reads: field(io, "syscr"),
      writes: field(io, "syscw"),
      wakes,
    })
  }
  return rows
}

export function newPids(seen: Map<number, string>, before: Sample): void {
  for (const pid of pids()) {
    if (before.has(pid) || seen.has(pid)) continue
    const cmd = cmdOf(pid)
    if (cmd) seen.set(pid, cmd.replace(/\/\S*\//g, "").replace(/[0-9A-Z]{26}|[0-9a-f-]{36}|\d{3,}/g, "#").split(" ").slice(0, 4).join(" "))
  }
}

export const perMinute = (count: number, seconds: number): string => ((count / seconds) * 60).toFixed(count / seconds < 0.5 ? 1 : 0)

function top(counts: Map<string, number>): [string, number][] {
  return [...counts].sort((a, b) => b[1] - a[1])
}

export function spawnsBySite(file: string, from: number, to: number): [string, number][] {
  const counts = new Map<string, number>()
  for (const line of read(file).split("\n")) {
    if (!line) continue
    try {
      const row = JSON.parse(line) as { t: number; site: string; argv: string[] }
      if (row.t < from || row.t > to) continue
      const key = `${row.site}: ${row.argv.slice(0, 3).join(" ").replace(/\/\S*\//g, "")}`
      counts.set(key, (counts.get(key) ?? 0) + 1)
    } catch {}
  }
  return top(counts)
}

export function traceFiles(pid: number, seconds: number, file: string, root: string): [string, number][] | null {
  if (spawnSync("sh", ["-c", "command -v strace"]).status !== 0)
    spawnSync("sudo", ["apt-get", "install", "-y", "-qq", "strace"], { stdio: "ignore", timeout: 90_000 })
  spawnSync("sudo", ["timeout", "-s", "INT", String(seconds), "strace", "-f", "-qq", "-e", "trace=%file,execve,getdents64", "-o", file, "-p", String(pid)], {
    stdio: "ignore",
    timeout: (seconds + 20) * 1000,
  })
  if (!existsSync(file)) return null
  spawnSync("sudo", ["chmod", "a+r", file])
  const counts = new Map<string, number>()
  for (const line of read(file).split("\n")) {
    const hit = /^\d+\s+(\w+)\((?:AT_FDCWD, )?(?:"([^"]*)")?/.exec(line)
    if (!hit) continue
    const path = (hit[2] ?? "")
      .replace(root, "<root>")
      .replace(/[0-9A-Z]{26}|[0-9a-f]{8}-[0-9a-f-]{27}/g, "#")
      .replace(/\d{2,}/g, "#")
    const key = `${hit[1]} ${path}`
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return top(counts)
}

export function traceCalls(pid: number, seconds: number, file: string): [string, number][] | null {
  spawnSync("sudo", ["timeout", "-s", "INT", String(seconds), "strace", "-f", "-qq", "-c", "-o", file, "-p", String(pid)], {
    stdio: "ignore",
    timeout: (seconds + 20) * 1000,
  })
  if (!existsSync(file)) return null
  spawnSync("sudo", ["chmod", "a+r", file])
  const rows: [string, number][] = []
  for (const line of read(file).split("\n")) {
    const hit = /^\s*[\d.]+\s+[\d.]+\s+\d+\s+(\d+)\s+(?:\d+\s+)?(\w+)$/.exec(line)
    if (hit && hit[2] !== "total") rows.push([hit[2]!, Number(hit[1])])
  }
  return rows.sort((a, b) => b[1] - a[1])
}

export function traceWrites(pid: number, seconds: number, file: string): [string, number][] | null {
  const args = ["-f", "-qq", "-e", "trace=write,writev,sendto,sendmsg", "-s", "200", "-o", file, "-p", String(pid)]
  spawnSync("sudo", ["timeout", "-s", "INT", String(seconds), "strace", ...args], { stdio: "ignore", timeout: (seconds + 20) * 1000 })
  if (!existsSync(file)) return null
  spawnSync("sudo", ["chmod", "a+r", file])
  const counts = new Map<string, number>()
  for (const line of read(file).split("\n")) {
    const call = /^\d+\s+(\w+)\((\d+)/.exec(line)
    if (!call) continue
    const said = /\\"(name|channel|event|op|type|method)\\":\\"([\w.:-]+)/.exec(line)
    const key = said ? `${said[1]} ${said[2]}` : `${call[1]} with no name`
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  spawnSync("sudo", ["rm", "-f", file])
  return top(counts)
}

export function gitStarts(file: string, verb: string, from: number, to: number): number {
  let count = 0
  for (const line of read(file).split("\n")) {
    if (!line.includes('"event":"start"')) continue
    try {
      const row = JSON.parse(line) as { time: string; argv: string[] }
      const at = Date.parse(row.time)
      if (at >= from && at <= to && row.argv[1] === verb) count++
    } catch {}
  }
  return count
}
