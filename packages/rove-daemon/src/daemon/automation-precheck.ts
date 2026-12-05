import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { type AutomationEnvPolicy, automationEnvPolicy, filterAutomationEnv } from "./automation-env.ts"
import type { Automation, AutomationPrecheck, AutomationPrecheckResult } from "./contracts.ts"
import { logOncePerChange } from "./log-once.ts"
import { resolveLoginShell } from "./platform-shell.js"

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
): Promise<AutomationPrecheckResult> {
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

  return new Promise((resolve) => {
    const out: (Buffer | string)[] = []
    const err: (Buffer | string)[] = []
    let settled = false
    let timedOut = false

    const finish = (exitCode: number | null, timedOut: boolean): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({
        exitCode,
        timedOut,
        stdout: tail(out),
        stderr: tail(err),
        durationMs: Date.now() - startedAt,
      })
    }

    const timer = setTimeout(() => {
      timedOut = true
      if (child) killGroup(child)
      finish(null, true)
    }, timeoutMs)
    timer.unref?.()

    let child: ReturnType<typeof spawn> | undefined
    try {
      const childEnv = filterAutomationEnv(process.env, {
        ...envPolicy,
        ...(env ? { extraEnv: env } : {}),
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

export async function precheckSkip(
  routine: Pick<Automation, "id" | "name" | "scrubEnv" | "envAllow" | "webhook">,
  precheck: NonNullable<Automation["precheck"]>,
  cwd: string,
  env: Readonly<Record<string, string>> | undefined,
): Promise<{ readonly precheckResult: AutomationPrecheckResult; readonly reason: string } | undefined> {
  const result = await runAutomationPrecheck(precheck, cwd, undefined, env, automationEnvPolicy(routine))
  if (precheckPassed(result)) {
    logOncePerChange(`precheck:${routine.id}`, "automation", undefined)
    return undefined
  }
  const reason = formatPrecheckSkip(result)
  logOncePerChange(`precheck:${routine.id}`, "automation", `skip ${routine.name}: ${reason}`)
  return { precheckResult: result, reason }
}
