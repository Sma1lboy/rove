export interface TypingDeps {
  readonly send: (typing: boolean) => Promise<void>
  readonly isRunning: () => Promise<boolean>
  readonly sleep: (ms: number) => Promise<unknown>
  readonly now: () => number
  readonly log: (message: string) => void
}

export interface TypingTimings {
  readonly keepaliveMs: number
  readonly warmupMs: number
  readonly maxMs: number
}

export const TYPING_TIMINGS: TypingTimings = { keepaliveMs: 5_000, warmupMs: 30_000, maxMs: 15 * 60_000 }

export interface TypingHandle {
  stop(): void
  readonly done: Promise<void>
}

export function startTyping(deps: TypingDeps, timings: TypingTimings = TYPING_TIMINGS): TypingHandle {
  let stopped = false
  const send = (typing: boolean) =>
    deps.send(typing).catch((err) => deps.log(`typing ${typing ? "on" : "off"} failed: ${String(err)}`))

  async function run(): Promise<void> {
    const startedAt = deps.now()
    let seenRunning = false
    await send(true)
    try {
      while (!stopped) {
        await deps.sleep(timings.keepaliveMs)
        if (stopped) break
        const elapsed = deps.now() - startedAt
        if (elapsed >= timings.maxMs) break
        const running = await deps.isRunning().catch(() => false)
        if (running) seenRunning = true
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
