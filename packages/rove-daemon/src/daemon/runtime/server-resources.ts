import { logDaemonError } from "../infra/crash-log.ts"

const SHUTDOWN_BUDGET_MS = 4_000
const STEP_MS = 1_000
const LATE_STEP_MS = 250

interface Cleanup {
  readonly name: string
  readonly close: () => unknown
  readonly maxMs: number
}

async function settlesWithin(work: Promise<unknown>, ms: number): Promise<boolean> {
  const { promise: late, resolve } = Promise.withResolvers<false>()
  const timer = setTimeout(() => resolve(false), ms)
  try {
    return await Promise.race([work.then(() => true), late])
  } finally {
    clearTimeout(timer)
  }
}

export class DaemonResources {
  private readonly cleanup: Cleanup[] = []
  private closing: Promise<void> | undefined
  private readonly done = Promise.withResolvers<void>()
  readonly closed = this.done.promise

  defer(name: string, close: () => unknown, maxMs = STEP_MS): void {
    this.cleanup.push({ name, close, maxMs })
  }

  close(): Promise<void> {
    this.closing ??= this.dispose().finally(() => this.done.resolve())
    return this.closing
  }

  private async dispose(): Promise<void> {
    const deadline = Date.now() + SHUTDOWN_BUDGET_MS
    for (const { name, close, maxMs } of this.cleanup.reverse()) {
      const ms = Math.max(LATE_STEP_MS, Math.min(maxMs, deadline - Date.now()))
      try {
        if (await settlesWithin(Promise.resolve(close()), ms)) continue
        logDaemonError("daemon-shutdown", new Error(`${name} did not finish within ${ms}ms; stopping without it`))
      } catch (err) {
        logDaemonError("daemon-shutdown", err)
      }
    }
  }
}
