import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { defaultDaemonLogPath, defaultPtyHostLogPath } from "@sma1lboy/rove-daemon/daemon/paths"

const REPORT_ENV_SUFFIXES = [
  "HOME_DIR",
  "DAEMON_SOCKET_PATH",
  "SOCKET_PATH",
  "PTY_SOCKET_PATH",
  "PTY_PORT",
  "WEB_HOST",
  "BIN_PATH",
  "DEV",
  "DEBUG",
  "TERMINAL_BACKEND",
  "TASK_ID",
  "TAB_ID",
] as const

const REPORT_ENV_KEYS: readonly string[] = [
  "SHELL",
  "TERM",
  "TERM_PROGRAM",
  "TERM_PROGRAM_VERSION",
  "COLORTERM",
  "VISUAL",
  "EDITOR",
  ...REPORT_ENV_SUFFIXES.flatMap((suffix) => [`ROVE_${suffix}`, `ROVE_${suffix}`]),
  "ROVE_INVOKED_AS",
]

const LOG_TAIL_LINES = 200

function logTail(path: string, count: number): string {
  try {
    return readFileSync(path, "utf8")
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .slice(-count)
      .join("\n")
  } catch {
    return ""
  }
}

export function reportEnvLines(env: NodeJS.ProcessEnv): string[] {
  const shown = new Set<string>(REPORT_ENV_KEYS)
  const keys = new Set<string>(shown)
  for (const key of Object.keys(env)) if (key.startsWith("ROVE_") || key.startsWith("ROVE_")) keys.add(key)
  return [...keys].sort().map((key) => {
    const value = env[key]
    if (value === undefined) return `${key}=(unset)`
    return shown.has(key) ? `${key}=${value}` : `${key}=(set)`
  })
}

export function buildReportBundle(
  doctorLines: readonly string[],
  parts: { generatedAt: string; env: NodeJS.ProcessEnv; daemonLog: string; ptyLog: string },
): string {
  return [
    "# Rove doctor report",
    `generated: ${parts.generatedAt}`,
    "",
    "## diagnosis",
    ...doctorLines,
    "",
    "## environment",
    ...reportEnvLines(parts.env),
    "",
    `## daemon.log (last ${LOG_TAIL_LINES} lines)`,
    parts.daemonLog || "(empty or absent)",
    "",
    `## pty.log (last ${LOG_TAIL_LINES} lines)`,
    parts.ptyLog || "(empty or absent)",
    "",
  ].join("\n")
}

export function writeReportBundle(doctorLines: readonly string[]): string {
  const dir = dirname(defaultDaemonLogPath())
  mkdirSync(dir, { recursive: true })
  const path = join(dir, "rove-doctor-report.txt")
  writeFileSync(
    path,
    buildReportBundle(doctorLines, {
      generatedAt: new Date().toISOString(),
      env: process.env,
      daemonLog: logTail(defaultDaemonLogPath(), LOG_TAIL_LINES),
      ptyLog: logTail(defaultPtyHostLogPath(), LOG_TAIL_LINES),
    }),
  )
  return path
}
