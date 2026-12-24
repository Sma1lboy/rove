const MOST = 3

let hands = 0
const lines = new Set<CutShort>()

export function byHand<T>(ask: () => T): T {
  hands++
  setTimeout(() => hands--)
  return ask()
}

export function fileByHand(path: string): void {
  for (const line of lines) line.again(path)
}

export interface Asks {
  readonly key: string
  readonly about: string
}

export function asksFor(op: string, args: Record<string, unknown>): Asks {
  const key = JSON.stringify([op, { ...args, scope: undefined, content: undefined }])
  return { key, about: typeof args.path === "string" ? args.path : key }
}

const sameFile = (a: string, b: string): boolean => a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`)

export class CutShort {
  private readonly counts = new Map<string, Map<string, number>>()

  constructor() {
    lines.add(this)
  }

  asked({ about }: Asks): void {
    if (hands > 0) this.counts.delete(about)
  }

  again(path: string): void {
    for (const about of this.counts.keys()) if (sameFile(about, path)) this.counts.delete(about)
  }

  often({ key, about }: Asks): boolean {
    return (this.counts.get(about)?.get(key) ?? 0) >= MOST
  }

  answered({ key, about }: Asks): void {
    this.counts.get(about)?.delete(key)
  }

  lost(waiting: Iterable<{ readonly asks: Asks; readonly big: boolean }>): void {
    const cut = new Map<string, Asks>()
    for (const { asks, big } of waiting) if (big || this.counts.get(asks.about)?.has(asks.key)) cut.set(asks.key, asks)
    for (const { key, about } of cut.values()) {
      const questions = this.counts.get(about) ?? new Map<string, number>()
      this.counts.set(about, questions.set(key, (questions.get(key) ?? 0) + 1))
    }
  }
}
