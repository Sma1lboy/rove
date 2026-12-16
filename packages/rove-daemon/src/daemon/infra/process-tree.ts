import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { dirname, join } from "node:path"

const TASKKILL_TIMEOUT_MS = 5_000

const MSYS_PS_TIMEOUT_MS = 5_000

interface MsysProcessRow {
  readonly pid: number
  readonly ppid: number
  readonly winpid: number
}

export function parseMsysPs(output: string): MsysProcessRow[] {
  const rows: MsysProcessRow[] = []
  for (const line of output.split(/\r?\n/)) {
    const m = /^\s*[A-Z]?\s+(\d+)\s+(\d+)\s+\d+\s+(\d+)\s/.exec(` ${line}`)
    if (m) rows.push({ pid: Number(m[1]), ppid: Number(m[2]), winpid: Number(m[3]) })
  }
  return rows
}

export function msysDescendantWinpids(rows: readonly MsysProcessRow[], rootWinpid: number): number[] {
  const root = rows.find((row) => row.winpid === rootWinpid)
  if (!root) return []
  const children = new Map<number, MsysProcessRow[]>()
  for (const row of rows) {
    if (row.pid === row.ppid) continue
    const siblings = children.get(row.ppid)
    if (siblings) siblings.push(row)
    else children.set(row.ppid, [row])
  }
  const found = new Set<number>()
  const seen = new Set<number>([root.pid])
  const queue = [root.pid]
  while (queue.length > 0) {
    const pid = queue.shift() as number
    for (const child of children.get(pid) ?? []) {
      if (seen.has(child.pid)) continue
      seen.add(child.pid)
      queue.push(child.pid)
      if (child.winpid !== rootWinpid) found.add(child.winpid)
    }
  }
  return [...found]
}

export function msysPsFor(shellFile: string | undefined): string | null {
  if (!shellFile || !/bash(\.exe)?$/i.test(shellFile)) return null
  const dir = dirname(shellFile)
  for (const candidate of [join(dir, "ps.exe"), join(dir, "..", "usr", "bin", "ps.exe")]) {
    if (existsSync(candidate)) return candidate
  }
  return null
}

function readMsysDescendants(psPath: string, rootWinpid: number): Promise<number[]> {
  return new Promise((resolve) => {
    execFile(psPath, ["-l"], { windowsHide: true, timeout: MSYS_PS_TIMEOUT_MS }, (err, stdout) => {
      resolve(err ? [] : msysDescendantWinpids(parseMsysPs(String(stdout)), rootWinpid))
    })
  })
}

export async function taskkillProcessTree(pid: number, shellFile?: string): Promise<string> {
  const psPath = msysPsFor(shellFile)
  const descendants = psPath ? await readMsysDescendants(psPath, pid) : []
  const pids = [pid, ...descendants]
  const label = `taskkill /T /F ${pids.map((p) => `/PID ${p}`).join(" ")}`
  return new Promise((resolve) => {
    execFile(
      "taskkill",
      ["/T", "/F", ...pids.flatMap((p) => ["/PID", String(p)])],
      { windowsHide: true, timeout: TASKKILL_TIMEOUT_MS },
      (err, stdout, stderr) => {
        const detail = [stdout, stderr].join(" ").trim().replace(/\s+/g, " ") || err?.message || ""
        resolve(err ? `${label} did not complete: ${detail}` : `${label}: ${detail}`)
      },
    )
  })
}
