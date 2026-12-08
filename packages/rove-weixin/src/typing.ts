import type { AgentStatus } from "./commands.ts"

export interface TypingDeps {
  readonly send: (typing: boolean) => Promise<void>
  readonly isRunning: () => Promise<boolean>
  readonly status?: () => Promise<AgentStatus | null>
  readonly hasReplied?: () => boolean
  readonly sentAt?: number
  readonly onBlocked?: (status: AgentStatus) => Promise<void> | void
  readonly sleep: (ms: number) => Promise<unknown>
  readonly now: () => number
  readonly log: (message: string) => void
}

export interface TypingTimings {
  readonly keepaliveMs: number
  readonly warmupMs: number
  readonly maxMs: number
}

const TYPING_TIMINGS: TypingTimings = { keepaliveMs: 5_000, warmupMs: 30_000, maxMs: 15 * 60_000 }
const BLOCKED_STATES = new Set<string>(["dead", "rate_limited", "error", "permission_needed"])

export interface TypingHandle {
  stop(): void
  readonly done: Promise<void>
}

export function startTyping(deps: TypingDeps, timings: TypingTimings = TYPING_TIMINGS): TypingHandle {
  let stopped = false
  const send = (typing: boolean) =>
    deps.send(typing).catch((err) => deps.log(`typing ${typing ? "on" : "off"} failed: ${String(err)}`))

  async function pollStatus(): Promise<AgentStatus> {
    if (deps.status) {
      const current = await deps.status().catch(() => null)
      if (current) return current
    }
    const running = await deps.isRunning().catch(() => false)
    return { state: running ? "running" : "idle" }
  }

  async function run(): Promise<void> {
    const startedAt = deps.now()
    let seenRunning = false
    await send(true)
    try {
      while (!stopped) {
        await deps.sleep(timings.keepaliveMs)
        if (stopped || deps.hasReplied?.()) break
        const elapsed = deps.now() - startedAt
        if (elapsed >= timings.maxMs) break
        const status = await pollStatus()
        if (stopped || deps.hasReplied?.()) break
        if (BLOCKED_STATES.has(status.state)) {
          const fresh =
            status.state === "dead" || deps.sentAt === undefined || status.at === undefined || status.at >= deps.sentAt
          if (fresh || elapsed >= timings.warmupMs) {
            try {
              await deps.onBlocked?.(status)
            } catch (err) {
              deps.log(`blocked notice failed: ${String(err)}`)
            }
            break
          }
          await send(true)
          continue
        }
        if (status.state === "running") seenRunning = true
        else if (seenRunning || elapsed >= timings.warmupMs) break
        await send(true)
      }
    } finally {
      await send(false)
    }
  }

  return {
    stop: () => {
      stopped = true
    },
    done: run(),
  }
}
