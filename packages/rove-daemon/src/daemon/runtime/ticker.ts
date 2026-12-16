import { logDaemonError } from "../infra/crash-log.ts"

function isThenable(value: unknown): value is Promise<unknown> {
  return typeof (value as { then?: unknown } | null | undefined)?.then === "function"
}

export interface TickerOptions {
  readonly name: string
  readonly tickMs: number
  readonly gate?: () => boolean
  readonly immediate?: boolean
  readonly run: () => unknown
  readonly onStop?: () => void
}

export function startTicker(opts: TickerOptions): () => Promise<void> {
  if (opts.tickMs <= 0) return async () => {}
  let running: Promise<void> | null = null
  let stopped = false
  const tick = (): void => {
    if (stopped || (opts.gate && !opts.gate())) return
    if (running) return
    let result: unknown
    try {
      result = opts.run()
    } catch (err) {
      logDaemonError(opts.name, err)
      return
    }
    if (!isThenable(result)) return
    running = Promise.resolve(result)
      .then(() => undefined)
      .catch((err: unknown) => logDaemonError(opts.name, err))
      .finally(() => {
        running = null
      })
  }
  if (opts.immediate) tick()
  const timer = setInterval(tick, opts.tickMs)
  timer.unref?.()
  return async () => {
    try {
      if (!stopped) {
        stopped = true
        clearInterval(timer)
        opts.onStop?.()
      }
    } finally {
      await running
    }
  }
}
