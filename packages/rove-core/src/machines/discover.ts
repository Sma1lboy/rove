import { spawn } from "node:child_process"
import { mkdirSync } from "node:fs"
import { posix } from "node:path"
import { shQuote } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { type MachineConfig, sshTargetOf } from "@sma1lboy/rove-core/machines/registry.ts"
import { machineSocketDir, machineSshArgs } from "@sma1lboy/rove-core/machines/ssh-args.ts"
import {
  WINDOWS_LOCATE_ROVE,
  WINDOWS_ROVE_MISSING,
  WINDOWS_SCRIPTS_DISABLED,
  WINDOWS_SSHD_BANNER,
  isWindowsMachine,
  isWindowsPath,
  windowsNoRoveMessage,
  windowsRoveCommand,
} from "@sma1lboy/rove-core/machines/windows-remote.ts"
import { PRE_RENAME_VERSION_KEY } from "@sma1lboy/rove-daemon/daemon/infra/pre-rename-runtime.ts"
import { type SshFailureKind, classifySshFailure, sshFailureRemedy } from "./ssh-failure.ts"

export interface RemoteDaemonStatus {
  readonly socketPath: string
  readonly ptySocketPath: string
  readonly homeDir: string
  readonly hostname: string
  readonly roveVersion: string
  readonly daemonPid: number
  readonly relayPreamble: boolean
}

export interface DiscoverResult {
  readonly ok: true
  readonly status: RemoteDaemonStatus
  readonly roveBin?: string
  readonly loginPath?: string
  readonly shellNoise?: number
}
export interface DiscoverFailure {
  readonly ok: false
  readonly code: "SSH_FAILED" | "NO_ROVE" | "NO_DAEMON" | "BAD_STATUS"
  readonly message: string
  readonly windows?: boolean
  readonly ssh?: SshFailureKind
}

interface DiscoverOptions {
  readonly home?: string
  readonly signal?: AbortSignal
  readonly sshFlags?: readonly string[]
}

export async function runOnMachine(
  alias: string,
  config: MachineConfig,
  command: string,
  opts: {
    readonly home?: string
    readonly timeoutMs?: number
    readonly sshFlags?: readonly string[]
    readonly signal?: AbortSignal
    readonly wake?: true
  } = {},
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const mux = opts.sshFlags === undefined
  if (mux) {
    try {
      mkdirSync(machineSocketDir(alias, opts.home), { recursive: true, mode: 0o700 })
    } catch {}
  }
  const base = machineSshArgs(alias, config, { home: opts.home, mux, wake: opts.wake ?? false })
  const argv = [base[0] ?? "ssh", ...(opts.sshFlags ?? []), ...base.slice(1), command]
  return await new Promise((resolve) => {
    let stdout = ""
    let stderr = ""
    let settled = false
    const done = (exitCode: number): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ stdout, stderr, exitCode })
    }
    const child = spawn(argv[0] ?? "ssh", argv.slice(1), { stdio: ["ignore", "pipe", "pipe"], signal: opts.signal })
    const timer = setTimeout(() => {
      child.kill("SIGKILL")
      stderr += "\ntimed out"
      done(-1)
    }, opts.timeoutMs ?? 30_000)
    child.stdout?.on("data", (c: Buffer) => {
      stdout += c.toString()
    })
    child.stderr?.on("data", (c: Buffer) => {
      stderr += c.toString()
    })
    child.on("error", () => done(-1))
    child.on("close", (code) => done(code ?? -1))
  })
}

export function unansweringDaemonPid(stdout: string): number | null {
  const match = /\(stale pidfile pid=(\d+)\)/.exec(stdout)
  return match ? Number(match[1]) : null
}

export async function discoverMachine(
  alias: string,
  config: MachineConfig,
  opts: DiscoverOptions = {},
): Promise<DiscoverResult | DiscoverFailure> {
  const loginPath =
    config.loginPath ?? (isWindowsMachine(config) ? undefined : await resolveLoginPath(alias, config, opts))
  const known = { ...config, ...(loginPath ? { loginPath } : {}) }
  const learned = (found: DiscoverResult): DiscoverResult => (loginPath ? { ...found, loginPath } : found)
  const found = await probe(alias, known, known.roveBin, opts)
  if (found.ok) return learned(found)
  if (found.code !== "NO_ROVE") return found
  const locate = found.windows ? WINDOWS_LOCATE_ROVE : LOCATE_ROVE_SCRIPT
  const located = parseLocatedRove((await runOnMachine(alias, known, locate, opts)).stdout)
  if (!located || located === config.roveBin) return found
  const retry = await probe(alias, known, located, opts)
  return retry.ok ? learned({ ...retry, roveBin: located }) : retry
}

export const isTooOld = (failure: DiscoverFailure): boolean =>
  failure.code === "BAD_STATUS" && /too old/.test(failure.message)

const PATH_MARK = "@@rove-path@@"

export const LOGIN_PATH_SCRIPT = `"\${SHELL:-sh}" -ilc 'printf "${PATH_MARK}%s${PATH_MARK}" "$PATH"' </dev/null 2>/dev/null`

export function parseLoginPath(stdout: string): string | undefined {
  const path = new RegExp(`${PATH_MARK}([^\n]*?)${PATH_MARK}`).exec(stdout)?.[1]?.trim()
  return path?.startsWith("/") ? path : undefined
}

async function resolveLoginPath(
  alias: string,
  config: MachineConfig,
  opts: DiscoverOptions,
): Promise<string | undefined> {
  return parseLoginPath((await runOnMachine(alias, config, LOGIN_PATH_SCRIPT, { ...opts, timeoutMs: 10_000 })).stdout)
}

export function learnedFrom(found: DiscoverResult): {
  sockets: { daemon: string; pty: string }
  roveBin?: string
  loginPath?: string
  relayPreamble?: true
} {
  return {
    sockets: { daemon: found.status.socketPath, pty: found.status.ptySocketPath },
    ...(found.roveBin ? { roveBin: found.roveBin } : {}),
    ...(found.loginPath ? { loginPath: found.loginPath } : {}),
    ...(found.status.relayPreamble ? { relayPreamble: true as const } : {}),
  }
}

type RoveOn = Pick<MachineConfig, "roveBin" | "loginPath">

export function remoteRove(machine: RoveOn, args: readonly string[]): string {
  if (machine.roveBin && isWindowsPath(machine.roveBin)) return windowsRoveCommand(machine.roveBin, args)
  return [roveCommand(machine), ...args].join(" ")
}

export function roveCommand({ roveBin, loginPath }: RoveOn): string {
  const dirs = [roveBin ? shQuote(posix.dirname(roveBin)) : "", loginPath ? shQuote(loginPath) : ""].filter(Boolean)
  const bin = roveBin ? shQuote(roveBin) : "rove"
  return dirs.length > 0 ? `PATH=${dirs.join(":")}:"$PATH" ${bin}` : bin
}

const LOCATE_ROVE_SCRIPT = [
  `p=$("\${SHELL:-sh}" -lc 'command -v rove' 2>/dev/null)`,
  `if [ -n "$p" ] && [ -x "$p" ]; then echo "ROVE_BIN=$p"; exit 0; fi`,
  `for p in "$HOME/.bun/bin/rove" "$HOME/.npm-global/bin/rove" "$HOME/.local/bin/rove" /opt/homebrew/bin/rove /usr/local/bin/rove "$HOME"/.nvm/versions/node/*/bin/rove; do`,
  `  if [ -x "$p" ]; then echo "ROVE_BIN=$p"; exit 0; fi`,
  "done",
  "exit 1",
].join("\n")

export function parseLocatedRove(stdout: string): string | null {
  const match = /^ROVE_BIN=((?:\/|[A-Za-z]:\\)\S.*)$/m.exec(stdout)
  return match?.[1]?.trim() ?? null
}

const ROVE_MISSING =
  /(?:^|\W)rove:? (?:command not found|not found)|command not found:? rove|\/rove:? No such file or directory|no such file or directory: \S*\/rove\b/i

async function probe(
  alias: string,
  config: MachineConfig,
  roveBin: string | undefined,
  opts: DiscoverOptions,
): Promise<DiscoverResult | DiscoverFailure> {
  const status = remoteRove({ ...config, roveBin }, ["daemon", "status", "--json"])
  const first = await runOnMachine(alias, config, status, opts)
  const parsed = parseStatusJson(first.stdout)
  if (parsed) return withNoise(windowsReady(alias, parsed), first.stdout)
  const combined = `${first.stdout}\n${first.stderr}`.trim()
  if (WINDOWS_ROVE_MISSING.test(combined) || WINDOWS_SCRIPTS_DISABLED.test(combined)) {
    return { ok: false, code: "NO_ROVE", windows: true, message: windowsNoRoveMessage(alias, combined) }
  }
  if (ROVE_MISSING.test(combined)) {
    return {
      ok: false,
      code: "NO_ROVE",
      message: `Rove is not installed on ${alias}: not on its PATH, its login shell's PATH, or the usual bun/npm/nvm install dirs. Install it there with \`npm i -g @sma1lboy/rove\`, then re-run.`,
    }
  }
  if (first.exitCode === 255 || first.exitCode === -1) {
    const ssh = classifySshFailure(first.stderr)
    const windows =
      isWindowsMachine(config) || (ssh === "auth-denied" && (await sshServerIsWindows(alias, config, opts)))
    const remedy = sshFailureRemedy(ssh, sshTargetOf(config), windows)
    return {
      ok: false,
      code: "SSH_FAILED",
      ssh,
      ...(windows ? { windows } : {}),
      message:
        config.sandbox && combined ? combined : ssh === "unknown" && combined ? `${remedy}\n${combined}` : remedy,
    }
  }
  const pid = unansweringDaemonPid(first.stdout)
  if (pid && !isWindowsMachine(config)) {
    const alive = await runOnMachine(alias, config, `kill -0 ${pid}`, opts)
    if (alive.exitCode === 0) {
      return {
        ok: false,
        code: "NO_DAEMON",
        message: `the Rove daemon on ${alias} (pid ${pid}) is running but did not answer: it is busy or hung. It was left alone, because restarting it stops whatever it is doing. If it stays this way, run \`rove daemon restart\` on ${alias}.`,
      }
    }
  }
  const started = await runOnMachine(alias, config, remoteRove({ ...config, roveBin }, ["daemon", "restart"]), {
    ...opts,
    timeoutMs: 60_000,
  })
  const second = await runOnMachine(alias, config, status, opts)
  const retry = parseStatusJson(second.stdout)
  if (retry) return withNoise(windowsReady(alias, retry), second.stdout)
  if (looksLikeOldStatus(second.stdout)) {
    return {
      ok: false,
      code: "BAD_STATUS",
      message: `${alias} runs a Rove too old for machines (its \`daemon status\` reports no pty socket). Upgrade it: \`ssh ${alias} npm i -g @sma1lboy/rove\`.`,
    }
  }
  return {
    ok: false,
    code: started.exitCode === 0 ? "BAD_STATUS" : "NO_DAEMON",
    message: `could not read a daemon status from ${alias}: ${`${second.stdout}\n${second.stderr}\n${started.stderr}`.trim() || "no output"}`,
  }
}

function withNoise(found: DiscoverResult | DiscoverFailure, stdout: string): DiscoverResult | DiscoverFailure {
  const noise = Buffer.byteLength(stdout.slice(0, Math.max(0, stdout.indexOf("{"))), "utf8")
  return found.ok && noise > 0 ? { ...found, shellNoise: noise } : found
}

export async function sshServerIsWindows(
  alias: string,
  config: MachineConfig,
  opts: DiscoverOptions = {},
): Promise<boolean> {
  const run = await runOnMachine(alias, config, "exit", { ...opts, timeoutMs: 15_000, sshFlags: ["-v"] })
  return WINDOWS_SSHD_BANNER.test(run.stderr)
}

function windowsReady(alias: string, status: RemoteDaemonStatus): DiscoverResult | DiscoverFailure {
  if (status.relayPreamble || !isWindowsPath(status.socketPath)) return { ok: true, status }
  return {
    ok: false,
    code: "BAD_STATUS",
    message: `${alias} runs a Rove too old to serve another machine from Windows (rove ${status.roveVersion || "?"}; it needs \`rove daemon relay --preamble\`). Update it there: \`npm install -g @sma1lboy/rove\`.`,
  }
}

function firstJsonObject(text: string): string | null {
  const start = text.indexOf("{")
  if (start < 0) return null
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = start; i < text.length; i++) {
    const ch = text[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === "\\") escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === "{") depth++
    else if (ch === "}" && --depth === 0) return text.slice(start, i + 1)
  }
  return null
}

export function looksLikeOldStatus(stdout: string): boolean {
  const json = firstJsonObject(stdout)
  if (json === null) return false
  try {
    const raw = JSON.parse(json) as Record<string, unknown>
    return typeof raw.socketPath === "string" && typeof raw.ptySocketPath !== "string"
  } catch {
    return false
  }
}

export function parseStatusJson(stdout: string): RemoteDaemonStatus | null {
  const json = firstJsonObject(stdout)
  if (json === null) return null
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    return null
  }
  if (!raw || typeof raw !== "object") return null
  const o = raw as Record<string, unknown>
  const socketPath = typeof o.socketPath === "string" ? o.socketPath : ""
  const ptySocketPath = typeof o.ptySocketPath === "string" ? o.ptySocketPath : ""
  if (!socketPath || !ptySocketPath) return null
  return {
    socketPath,
    ptySocketPath,
    homeDir: typeof o.homeDir === "string" ? o.homeDir : "",
    hostname: typeof o.hostname === "string" ? o.hostname : "",
    roveVersion: statusVersion(o),
    daemonPid: typeof o.daemonPid === "number" ? o.daemonPid : 0,
    relayPreamble: o.relayPreamble === true,
  }
}

function statusVersion(o: Record<string, unknown>): string {
  if (typeof o.roveVersion === "string") return o.roveVersion
  const old = o[PRE_RENAME_VERSION_KEY]
  return typeof old === "string" ? old : ""
}
