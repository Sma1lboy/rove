import { execFile, spawn } from "node:child_process"
import { appendFileSync, mkdirSync } from "node:fs"
import { detachOptions } from "../client/detached-spawn.ts"
import { rotateLogIfNeeded } from "../daemon/log-rotate.ts"
import { OWNER_ONLY_DIR_MODE, OWNER_ONLY_FILE_MODE } from "../daemon/owner-only.ts"
import { buildPluginEnv } from "./env.ts"
import type { PluginCommandSpec } from "./manifest.ts"
import { pluginConfigDir, pluginLogPath, pluginStateDir } from "./plugin-paths.ts"

const OUTPUT_CAP = 8 * 1024

const PLUGIN_LOG_CAP_BYTES = 4 * 1024 * 1024

export const SHUTDOWN_GRACE_MS = 3_000

export const HOOK_TIMEOUT_MS = 30_000

export const HOOK_SLOW_MS = 2_000

export type HookKind = "startup" | "event" | "shutdown"

export type HookKillSet = Set<() => void>

export interface HookRunOptions {
  readonly pluginId: string
  readonly pluginRoot: string
  readonly spec: PluginCommandSpec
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

export function hookTimeoutMs(spec: PluginCommandSpec, kind: HookKind): number {
  return spec.timeoutMs ?? (kind === "shutdown" ? SHUTDOWN_GRACE_MS : HOOK_TIMEOUT_MS)
}

export function appendPluginLogRecord(
  pluginId: string,
  homeDir: string | undefined,
  record: Record<string, unknown>,
): void {
  try {
    const logPath = pluginLogPath(pluginId, homeDir)
    rotateLogIfNeeded(logPath, PLUGIN_LOG_CAP_BYTES)
    appendFileSync(logPath, `${JSON.stringify(record)}\n`, { mode: OWNER_ONLY_FILE_MODE })
  } catch {}
}

export async function runPluginHook(opts: HookRunOptions): Promise<void> {
  const { pluginId, spec, kind, label, homeDir } = opts
  const timeoutMs = hookTimeoutMs(spec, kind)
  const startedAt = Date.now()
  try {
    mkdirSync(pluginConfigDir(pluginId, homeDir), { recursive: true, mode: OWNER_ONLY_DIR_MODE })
    mkdirSync(pluginStateDir(pluginId, homeDir), { recursive: true, mode: OWNER_ONLY_DIR_MODE })
  } catch (err) {
    appendPluginLogRecord(pluginId, homeDir, {
      at: startedAt,
      kind,
      label,
      command: spec.command,
      exitCode: null,
      durationMs: Date.now() - startedAt,
      spawnError: String(err),
    })
    opts.log?.(`plugin ${pluginId} ${label}: ${String(err)}`)
    return
  }
  let exitCode: number | null = null
  let stdout = ""
  let stderr = ""
  let spawnError: string | undefined
  let timedOut = false
  await new Promise<void>((resolve) => {
    const [cmd, ...args] = spec.command
    const child = spawn(cmd as string, args, {
      cwd: opts.pluginRoot,
      env: buildPluginEnv({
        homeDir,
        socketPath: opts.socketPath,
        binPath: opts.binPath,
        pluginId,
        pluginRoot: opts.pluginRoot,
        extra: opts.extraEnv,
      }),
      stdio: ["ignore", "pipe", "pipe"],
      ...detachOptions(opts.platform),
    })
    const kill = (): void => {
      try {
        if (child.pid && (opts.platform ?? process.platform) === "win32") {
          execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }, (err) => {
            if (err) child.kill("SIGKILL")
          })
        } else if (child.pid) process.kill(-child.pid, "SIGKILL")
        else child.kill("SIGKILL")
      } catch {
        child.kill("SIGKILL")
      }
    }
    const deadline = setTimeout(() => {
      timedOut = true
      kill()
    }, timeoutMs)
    deadline.unref?.()
    const slow = setTimeout(
      () => {
        appendPluginLogRecord(pluginId, homeDir, {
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
      resolve()
    }
    child.stdout.on("data", (chunk: Buffer) => {
      if (stdout.length < OUTPUT_CAP) stdout += chunk.toString().slice(0, OUTPUT_CAP - stdout.length)
    })
    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < OUTPUT_CAP) stderr += chunk.toString().slice(0, OUTPUT_CAP - stderr.length)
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
  appendPluginLogRecord(pluginId, homeDir, {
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
    opts.log?.(`plugin ${pluginId} ${label}: killed after ${timeoutMs}ms (hook did not exit)`)
  } else if (spawnError || (exitCode !== null && exitCode !== 0)) {
    opts.log?.(`plugin ${pluginId} ${label}: ${spawnError ?? `exit ${exitCode}`}`)
  }
}
