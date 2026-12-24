import { execFileSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export const PREFIX = "rove-away-"
const PID_FILE = "harness.pid"
const UNOWNED_GRACE_MS = 60 * 60_000

export function within<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what}: no answer within ${Math.round(ms / 1000)}s`)), ms)
  })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

function table(): { pid: number; ppid: number; line: string }[] {
  const all = process.platform === "darwin" ? "-axEww" : "axeww"
  const out = execFileSync("ps", [all, "-o", "pid=,ppid=,command="], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 })
  return out.split("\n").flatMap((raw) => {
    const m = /^\s*(\d+)\s+(\d+)\s(.*)$/.exec(raw)
    return m && !/^ps -?axE?e?ww/.test(m[3]!) ? [{ pid: Number(m[1]), ppid: Number(m[2]), line: m[3]! }] : []
  })
}

const holders = (dir: string) => table().filter((p) => p.pid !== process.pid && p.line.includes(dir)).map((p) => p.pid)

function descendants(root: number): number[] {
  const all = table()
  const found: number[] = []
  const walk = (pid: number) => {
    for (const p of all) if (p.ppid === pid) {
      found.push(p.pid)
      walk(p.pid)
    }
  }
  walk(root)
  return found
}

function signal(pids: readonly number[], sig: NodeJS.Signals): void {
  for (const pid of pids) {
    try {
      process.kill(pid, sig)
    } catch {}
  }
}

async function stopAll(list: () => number[]): Promise<number[]> {
  for (const sig of ["SIGTERM", "SIGKILL"] as const) {
    const pids = list()
    if (!pids.length) return []
    signal(pids, sig)
    for (let i = 0; i < 50 && list().length; i++) await Bun.sleep(100)
  }
  return list()
}

export const stopChildren = (): Promise<number[]> => stopAll(() => descendants(process.pid))

export function claim(root: string): void {
  writeFileSync(join(root, PID_FILE), String(process.pid))
}

export async function release(root: string, keep: boolean, children = true): Promise<string[]> {
  const problems: string[] = []
  const left = await stopAll(() => holders(root))
  if (left.length) problems.push(`processes still using ${root}: ${left.join(", ")}`)
  const kids = children ? await stopChildren() : []
  if (kids.length) problems.push(`child processes still running: ${kids.join(", ")}`)
  if (!keep) {
    rmSync(root, { recursive: true, force: true, maxRetries: 3 })
    if (existsSync(root)) problems.push(`could not remove ${root}`)
  }
  return problems
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export async function sweepStale(tmp: string, log: (line: string) => void): Promise<void> {
  for (const name of readdirSync(tmp)) {
    if (!name.startsWith(PREFIX)) continue
    const dir = join(tmp, name)
    const pidFile = join(dir, PID_FILE)
    let owned: boolean
    try {
      owned = existsSync(pidFile)
        ? alive(Number(readFileSync(pidFile, "utf8")))
        : Date.now() - statSync(dir).mtimeMs < UNOWNED_GRACE_MS
    } catch {
      continue
    }
    if (owned) continue
    const problems = await release(dir, false, false).catch((err) => [String(err)])
    log(problems.length ? `left over from an earlier run, not fully cleaned: ${problems.join("; ")}` : `cleaned up ${dir} left by an earlier run`)
  }
}
