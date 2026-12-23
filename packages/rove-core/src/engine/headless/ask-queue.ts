import type { HeadlessAsk } from "./live.ts"

interface Waiting {
  readonly card: HeadlessAsk
  readonly resolve: (key: string) => void
}

export interface AskQueue {
  readonly open: () => boolean
  readonly ask: (card: HeadlessAsk, signal?: AbortSignal) => Promise<string>
  readonly answer: (key: string) => void
  readonly answerAll: (key: string) => void
}

export function askQueue(show: (card: HeadlessAsk) => void, settled: () => void): AskQueue {
  const waiting: Waiting[] = []
  const settle = (one: Waiting | undefined, key: string): void => {
    const at = one ? waiting.indexOf(one) : -1
    if (!one || at < 0) return
    waiting.splice(at, 1)
    one.resolve(key)
    if (at > 0) return
    const next = waiting[0]
    if (next) show(next.card)
    else settled()
  }
  return {
    open: () => waiting.length > 0,
    ask: (card, signal) =>
      new Promise((resolve) => {
        if (signal?.aborted) return resolve("deny")
        const one = { card, resolve }
        waiting.push(one)
        signal?.addEventListener("abort", () => settle(one, "deny"), { once: true })
        if (waiting.length === 1) show(card)
      }),
    answer: (key) => settle(waiting[0], key),
    answerAll: (key) => {
      for (const one of waiting.splice(1)) one.resolve(key)
      settle(waiting[0], key)
    },
  }
}
