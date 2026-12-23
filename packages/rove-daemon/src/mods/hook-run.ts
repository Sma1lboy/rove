import { execFile, spawn } from "node:child_process"
import { appendFileSync, mkdirSync } from "node:fs"
import { detachOptions } from "../client/detached-spawn.ts"
import { rotateLogIfNeeded } from "../daemon/infra/log-rotate.ts"
import { OWNER_ONLY_DIR_MODE, OWNER_ONLY_FILE_MODE } from "../daemon/infra/owner-only.ts"
import { buildModEnv } from "./env.ts"
import type { ModCommandSpec } from "./manifest.ts"
import { modConfigDir, modLogPath, modStateDir } from "./mod-paths.ts"

const OUTPUT_CAP = 8 * 1024

const MOD_LOG_CAP_BYTES = 4 * 1024 * 1024

export const SHUTDOWN_GRACE_MS = 3_000

export const HOOK_TIMEOUT_MS = 30_000

export const HOOK_SLOW_MS = 2_000

export type HookKind = "startup" | "event" | "shutdown" | "widget"

export type HookKillSet = Set<() => void>

export interface HookRunOptions {
  readonly modId: string
  readonly modRoot: string
  readonly spec: ModCommandSpec
  readonly kind: HookKind
  readonly label: string
  readonly extraEnv: Record<string, string>
  readonly platform?: NodeJS.Platform
  readonly homeDir?: string
  readonly socketPath: string
  readonly binPath: string
  readonly log?: (line: string) => void
  readonly inFlight?: HookKillSet
}

export function hookTimeoutMs(spec: ModCommandSpec, kind: HookKind): number {
  if (kind === "shutdown") return Math.min(spec.timeoutMs ?? SHUTDOWN_GRACE_MS, SHUTDOWN_GRACE_MS)
  return spec.timeoutMs ?? HOOK_TIMEOUT_MS
}

export function appendModLogRecord(modId: string, homeDir: string | undefined, record: Record<string, unknown>): void {
  try {
    const logPath = modLogPath(modId, homeDir)
    rotateLogIfNeeded(logPath, MOD_LOG_CAP_BYTES)
    appendFileSync(logPath, `${JSON.stringify(record)}\n`, { mode: OWNER_ONLY_FILE_MODE })
  } catch {}
}

export interface HookExecOutcome {
  readonly exitCode: number | null
  readonly stdout: string
  readonly stderr: string
  readonly spawnError?: string
  readonly timedOut: boolean
}

function killHookChild(child: ReturnType<typeof spawn>, platform: NodeJS.Platform | undefined): void {
  try {
    if (child.pid && (platform ?? process.platform) === "win32") {
      execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }, (err) => {
        if (err) child.kill("SIGKILL")
      })
    } else if (child.pid) process.kill(-child.pid, "SIGKILL")
    else child.kill("SIGKILL")
  } catch {
    child.kill("SIGKILL")
  }
}

export function spawnModHookProcess(
  opts: HookRunOptions,
  timeoutMs: number,
  startedAt: number,
): Promise<HookExecOutcome> {
  const { modId, spec, kind, label, homeDir } = opts
  let exitCode: number | null = null
  let stdout = ""
  let stderr = ""
  let spawnError: string | undefined
  let timedOut = false
  return new Promise<HookExecOutcome>((resolve) => {
    const [cmd, ...args] = spec.command
    const child = spawn(cmd as string, args, {
      cwd: opts.modRoot,
      env: buildModEnv({
        homeDir,
        socketPath: opts.socketPath,
        binPath: opts.binPath,
        modId,
        modRoot: opts.modRoot,
        extra: opts.extraEnv,
      }),
      stdio: ["ignore", "pipe", "pipe"],
      ...detachOptions(opts.platform),
    })
    const kill = (): void => killHookChild(child, opts.platform)
    const deadline = setTimeout(() => {
      timedOut = true
      kill()
    }, timeoutMs)
    deadline.unref?.()
    const slow = setTimeout(
      () => {
        appendModLogRecord(modId, homeDir, {
          at: startedAt,
          kind,
          label,
          command: spec.command,
          phase: "running",
          runningMs: Date.now() - startedAt,
          timeoutMs,
        })
      },
      Math.min(HOOK_SLOW_MS, Math.floor(timeoutMs / 2)),
    )
    slow.unref?.()
    opts.inFlight?.add(kill)
    const finish = (): void => {
      clearTimeout(deadline)
      clearTimeout(slow)
      opts.inFlight?.delete(kill)
      resolve({ exitCode, stdout, stderr, ...(spawnError ? { spawnError } : {}), timedOut })
    }
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      if (stdout.length < OUTPUT_CAP) stdout += chunk.slice(0, OUTPUT_CAP - stdout.length)
    })
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      if (stderr.length < OUTPUT_CAP) stderr += chunk.slice(0, OUTPUT_CAP - stderr.length)
    })
    child.on("error", (err) => {
      spawnError = String(err)
      finish()
    })
    child.on("close", (code) => {
      exitCode = code
      finish()
    })
  })
}

export function prepareModDirs(modId: string, homeDir: string | undefined): void {
  mkdirSync(modConfigDir(modId, homeDir), { recursive: true, mode: OWNER_ONLY_DIR_MODE })
  mkdirSync(modStateDir(modId, homeDir), { recursive: true, mode: OWNER_ONLY_DIR_MODE })
}

export async function runModHook(opts: HookRunOptions): Promise<void> {
  const { modId, spec, kind, label, homeDir } = opts
  const timeoutMs = hookTimeoutMs(spec, kind)
  const startedAt = Date.now()
  try {
    prepareModDirs(modId, homeDir)
  } catch (err) {
    appendModLogRecord(modId, homeDir, {
      at: startedAt,
      kind,
      label,
      command: spec.command,
      exitCode: null,
      durationMs: Date.now() - startedAt,
      spawnError: String(err),
    })
    opts.log?.(`mod ${modId} ${label}: ${String(err)}`)
    return
  }
  const { exitCode, stdout, stderr, spawnError, timedOut } = await spawnModHookProcess(opts, timeoutMs, startedAt)
  appendModLogRecord(modId, homeDir, {
    at: startedAt,
    kind,
    label,
    command: spec.command,
    exitCode,
    durationMs: Date.now() - startedAt,
    ...(timedOut ? { timedOut: true, timeoutMs } : {}),
    ...(stdout ? { stdout } : {}),
    ...(stderr ? { stderr } : {}),
    ...(spawnError ? { spawnError } : {}),
  })
  if (timedOut) {
    opts.log?.(`mod ${modId} ${label}: killed after ${timeoutMs}ms (hook did not exit)`)
  } else if (spawnError || (exitCode !== null && exitCode !== 0)) {
    opts.log?.(`mod ${modId} ${label}: ${spawnError ?? `exit ${exitCode}`}`)
  }
}
