import type { Draft, DraftStorage } from "./draft-slots.ts"

const SURE_CHARS = 2_500_000
const UNSEEN_CHARS = 100_000
const MOST_PER_CHAR = 6
const HEAD_CHARS = 4096
const PROBE = "rove.web.textRoom"

function answers(storage: DraftStorage): boolean {
  try {
    storage.setItem(PROBE, "1")
    storage.removeItem(PROBE)
    return true
  } catch {
    return false
  }
}

export function smallRoom(storage: DraftStorage | null) {
  const written = new Map<string, { readonly chars: number; readonly json: number }>()
  const most = (key: string, { length }: string): number => {
    const known = written.get(key) ?? (length <= UNSEEN_CHARS ? { chars: 0, json: 0 } : undefined)
    if (!known) return Number.POSITIVE_INFINITY
    return known.json + MOST_PER_CHAR * Math.abs(length - known.chars) + HEAD_CHARS
  }
  return {
    learn(key: string, text: string): void {
      if (text.length > SURE_CHARS) written.delete(key)
      else written.set(key, { chars: text.length, json: JSON.stringify(text).length })
    },
    takes(
      leaving: readonly (readonly [string, Draft])[],
      slotOf: (key: string) => string,
      over: number,
      under: number,
    ): boolean {
      const longest = Math.max(...leaving.map(([, { text }]) => text.length))
      if (!storage || longest <= over || longest >= under) return false
      let chars = leaving.reduce((sum, [key, { text }]) => sum + most(key, text), 0)
      if (chars > SURE_CHARS) return false
      const own = new Set(leaving.map(([key]) => slotOf(key)))
      for (let i = 0; i < storage.length; i++) {
        const name = storage.key(i) ?? ""
        if (!own.has(name)) chars += name.length + (storage.getItem(name)?.length ?? 0)
      }
      return chars <= SURE_CHARS && answers(storage)
    },
  }
}
