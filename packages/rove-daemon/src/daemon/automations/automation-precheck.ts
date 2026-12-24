import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import type {
  Automation,
  AutomationPrecheck,
  AutomationPrecheckResult,
  AutomationRun,
  AutomationRunStatus,
  PrecheckFireOn,
} from "../contracts/contracts.ts"
import { logOncePerChange } from "../infra/log-once.ts"
import { resolveLoginShell } from "../infra/platform-shell.js"
import { type AutomationEnvPolicy, automationEnvPolicy, filterAutomationEnv } from "./automation-env.ts"

const MAX_OUTPUT_CHARS = 4000

const MAX_TIMEOUT_SECONDS = 600

function killGroup(child: ReturnType<typeof spawn>): void {
  const pid = child.pid
  if (pid === undefined) return
  try {
    process.kill(-pid, "SIGKILL")
  } catch {
    try {
      child.kill("SIGKILL")
    } catch {}
  }
}

export function withWatchdog(command: string, timeoutSeconds: number): string {
  return [
    "set +m 2>/dev/null",
    `{ sleep ${timeoutSeconds} && { kill -9 -$$ 2>/dev/null || kill -9 $$ ; } ; } >/dev/null 2>&1 </dev/null &`,
    "__rove_watchdog=$!",
    `trap 'kill -9 "$__rove_watchdog" 2>/dev/null' EXIT`,
    command,
  ].join("\n")
}

export function tail(chunks: readonly (Buffer | string)[]): string {
  const text = Buffer.concat(chunks.map((c) => (typeof c === "string" ? Buffer.from(c) : c))).toString("utf8")
  if (text.length <= MAX_OUTPUT_CHARS) return text
  const points = Array.from(text)
  return points.length <= MAX_OUTPUT_CHARS ? text : points.slice(-MAX_OUTPUT_CHARS).join("")
}

export function runAutomationPrecheck(
  precheck: AutomationPrecheck,
  cwd: string,
  shell = resolveLoginShell({ fallback: "/bin/sh" }),
  env?: Readonly<Record<string, string>>,
  envPolicy?: AutomationEnvPolicy,
  stopping?: AbortSignal,
): Promise<AutomationPrecheckResult & { readonly cutOff?: true }> {
  const startedAt = Date.now()
  const timeoutMs = Math.min(Math.max(precheck.timeoutSeconds, 1), MAX_TIMEOUT_SECONDS) * 1000

  if (!existsSync(cwd)) {
    return Promise.resolve({
      exitCode: null,
      timedOut: false,
      stdout: "",
      stderr: `working directory does not exist: ${cwd}`,
      durationMs: 0,
    })
  }

  if (stopping?.aborted) {
    return Promise.resolve({ exitCode: null, timedOut: false, stdout: "", stderr: "", durationMs: 0, cutOff: true })
  }

  return new Promise((resolve) => {
    const out: (Buffer | string)[] = []
    const err: (Buffer | string)[] = []
    let settled = false
    let timedOut = false

    const finish = (exitCode: number | null, timedOut: boolean, cutOff = false): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      stopping?.removeEventListener("abort", stop)
      resolve({
        exitCode,
        timedOut,
        stdout: tail(out),
        stderr: tail(err),
        durationMs: Date.now() - startedAt,
        ...(cutOff ? { cutOff: true as const } : {}),
      })
    }

    const stop = (): void => {
      if (child) killGroup(child)
      finish(null, false, true)
    }

    const timer = setTimeout(() => {
      timedOut = true
      if (child) killGroup(child)
      finish(null, true)
    }, timeoutMs)
    timer.unref?.()

    let child: ReturnType<typeof spawn> | undefined
    stopping?.addEventListener("abort", stop, { once: true })
    try {
      const childEnv = filterAutomationEnv(process.env, {
        ...envPolicy,
        extraEnv: { ...env, ROVE_ROUTINE_DIR: cwd },
      })
      child = spawn(shell, ["-ilc", withWatchdog(precheck.command, timeoutMs / 1000 + 1)], {
        cwd,
        env: childEnv,
        stdio: ["ignore", "pipe", "pipe"],
        detached: process.platform !== "win32",
      })
    } catch (spawnError) {
      err.push(spawnError instanceof Error ? spawnError.message : String(spawnError))
      finish(null, false)
      return
    }

    child.stdout?.on("data", (chunk: Buffer | string) => out.push(chunk))
    child.stderr?.on("data", (chunk: Buffer | string) => err.push(chunk))
    child.on("error", (spawnError) => {
      if (timedOut) {
        finish(null, true)
        return
      }
      err.push(spawnError.message)
      finish(null, false)
    })
    child.on("close", (code) => finish(code, timedOut))
  })
}

export function precheckPassed(result: AutomationPrecheckResult): boolean {
  return result.exitCode === 0 && !result.timedOut
}

export function formatPrecheckSkip(result: AutomationPrecheckResult): string {
  if (result.timedOut) return `precheck timed out after ${result.durationMs}ms`
  if (result.exitCode === null) return `precheck could not run: ${result.stderr.trim() || "unknown error"}`
  return `precheck exited ${result.exitCode}`
}

const COUNTED: ReadonlySet<AutomationRunStatus> = new Set([
  "skipped_precheck",
  "dispatched",
  "revived",
  "ran",
  "script_failed",
])

export interface PrecheckSeen {
  readonly result: AutomationPrecheckResult
  readonly at: string
}

export function lastPrecheck(
  runs: readonly Pick<AutomationRun, "status" | "precheckResult" | "at">[],
): PrecheckSeen | undefined {
  const run = runs.find((r) => r.precheckResult && COUNTED.has(r.status))
  return run?.precheckResult ? { result: run.precheckResult, at: run.at } : undefined
}

export function previousPrecheckEnv(prev: PrecheckSeen | undefined): Record<string, string> {
  return {
    ROVE_PRECHECK_PREV_STATE: prev ? (precheckPassed(prev.result) ? "pass" : "fail") : "",
    ROVE_PRECHECK_PREV_EXIT: prev?.result.exitCode == null ? "" : String(prev.result.exitCode),
    ROVE_PRECHECK_PREV_STDOUT: prev?.result.stdout ?? "",
    ROVE_PRECHECK_PREV_AT: prev?.at ?? "",
  }
}

export function precheckHold(
  fireOn: PrecheckFireOn,
  now: AutomationPrecheckResult,
  prev: AutomationPrecheckResult | undefined,
): string | undefined {
  const passed = precheckPassed(now)
  const was = prev ? precheckPassed(prev) : undefined
  switch (fireOn) {
    case "pass":
      return passed ? undefined : formatPrecheckSkip(now)
    case "change":
      return !prev || passed !== was || now.stdout.trim() !== prev.stdout.trim() ? undefined : "precheck unchanged"
    case "recover":
      if (!passed) return formatPrecheckSkip(now)
      return was === false ? undefined : "precheck still passing"
    case "break":
      if (passed) return "precheck passed"
      return was === false ? `precheck still failing (${formatPrecheckSkip(now)})` : undefined
  }
}

export async function precheckSkip(
  routine: Pick<Automation, "id" | "name" | "scrubEnv" | "envAllow" | "webhook">,
  precheck: NonNullable<Automation["precheck"]>,
  cwd: string,
  env: Readonly<Record<string, string>> | undefined,
  prev?: PrecheckSeen,
  stopping?: AbortSignal,
): Promise<
  { readonly precheckResult: AutomationPrecheckResult; readonly reason?: string } | { readonly cutOff: true }
> {
  const result = await runAutomationPrecheck(
    precheck,
    cwd,
    undefined,
    { ...env, ...previousPrecheckEnv(prev) },
    automationEnvPolicy(routine),
    stopping,
  )
  if (result.cutOff) return { cutOff: true }
  const reason = precheckHold(precheck.fireOn ?? "pass", result, prev?.result)
  logOncePerChange(`precheck:${routine.id}`, "automation", reason ? `skip ${routine.name}: ${reason}` : undefined)
  return reason ? { precheckResult: result, reason } : { precheckResult: result }
}
