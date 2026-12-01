import { type PollScheduleState, maybeStartScheduledRun } from "./poll-scheduling.ts"

export {
  computeNextAllowedAt,
  shouldPoll,
  spawnCapture,
} from "./poll-scheduling.ts"

export interface BackgroundPollerConfig<T> {
  readonly run: (key: string, signal: AbortSignal) => Promise<T>
  readonly timeoutMs: number
  readonly slowRetryMs: number
  readonly minIntervalMs: number
  readonly equals?: (a: T, b: T) => boolean
  readonly initial: T
}

export interface BackgroundPoller<T> {
  read(key: string): T
  poll(key: string): void
  reset(): void
}

const changeListeners = new Set<() => void>()

export function subscribeBackgroundPolls(listener: () => void): () => void {
  changeListeners.add(listener)
  return () => {
    changeListeners.delete(listener)
  }
}

function notifyChanged(): void {
  for (const listener of changeListeners) {
    try {
      listener()
    } catch {}
  }
}

interface PollEntry<T> extends PollScheduleState {
  read: () => T
  write: (next: T) => void
}

export function createBackgroundPoller<T>(cfg: BackgroundPollerConfig<T>): BackgroundPoller<T> {
  const entries = new Map<string, PollEntry<T>>()
  const equals = cfg.equals ?? ((a, b) => a === b)

  function entryFor(key: string): PollEntry<T> {
    let entry = entries.get(key)
    if (!entry) {
      let current = cfg.initial
      entry = {
        read: () => current,
        write: (next) => {
          if (equals(current, next)) return
          current = next
          notifyChanged()
        },
        inFlight: false,
        nextAllowedAt: 0,
      }
      entries.set(key, entry)
    }
    return entry
  }

  return {
    read(key: string): T {
      if (!key) return cfg.initial
      return entryFor(key).read()
    },
    poll(key: string): void {
      if (!key) return
      const entry = entryFor(key)
      maybeStartScheduledRun(
        entry,
        cfg,
        (signal) => cfg.run(key, signal),
        (value) => entry.write(value),
      )
    },
    reset(): void {
      entries.clear()
    },
  }
}
