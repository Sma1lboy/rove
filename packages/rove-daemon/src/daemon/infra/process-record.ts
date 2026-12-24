import { spawnSync } from "node:child_process"
import { statSync } from "node:fs"
import { windowsPowershellPath } from "../../client/win-detached-launch.ts"
import { isProcessAlive } from "./process-alive.ts"

const RUNS_ROVE = /\bpty-host\b|\bdaemon["']?\s+["']?start\b/
const START_TIME_SLACK_MS = 2_000
const LOOKUP_TIMEOUT_MS = 5_000

interface RunningProcess {
  readonly startedAtMs: number
  readonly command: string
}

function readProcess(pid: number): RunningProcess | null {
  const windows = process.platform === "win32"
  const [file, args] = windows
    ? [
        windowsPowershellPath(process.env),
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          `$p = Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}'; if ($p) { $p.CreationDate.ToUniversalTime().ToString('o') + ' ' + $p.CommandLine }`,
        ],
      ]
    : ["ps", ["-ww", "-o", "lstart=,args=", "-p", String(pid)]]
  const { stdout } = spawnSync(file, args, {
    encoding: "utf8",
    timeout: LOOKUP_TIMEOUT_MS,
    windowsHide: true,
    env: { ...process.env, LC_ALL: "C" },
  })
  const row = (windows ? /^(\S+) (.*)/s : /^(\w+\s+\w+\s+\d+\s+[\d:]+\s+\d+)\s+(.*)/s).exec(stdout?.trim() ?? "")
  const startedAtMs = Date.parse(row?.[1] ?? "")
  return row && Number.isFinite(startedAtMs) ? { startedAtMs, command: row[2] ?? "" } : null
}

export function runsSomethingElse(pid: number): boolean {
  const found = readProcess(pid)
  return found !== null && !RUNS_ROVE.test(found.command)
}

export function processOfRecord(pid: number, recordPath: string): "ours" | "other" | "unknown" {
  const found = readProcess(pid)
  if (!found) return "unknown"
  try {
    const wroteIt = found.startedAtMs <= statSync(recordPath).mtimeMs + START_TIME_SLACK_MS
    return wroteIt && RUNS_ROVE.test(found.command) ? "ours" : "other"
  } catch {
    return "unknown"
  }
}

export function startedBy(pid: number, atMs: number): boolean {
  if (!pid || !isProcessAlive(pid)) return false
  const found = readProcess(pid)
  return !found || (found.startedAtMs <= atMs + START_TIME_SLACK_MS && RUNS_ROVE.test(found.command))
}
