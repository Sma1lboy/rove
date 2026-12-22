import { useEffect } from "react"
import { createStore, useStore } from "../../store.ts"

const DOUBLE_PRESS_MS = 1000
const NOT_KNOWN = "?"
const KEPT = "rove.web.drafts.asks"
const writtenUnder = new Map<string, string>()
const toldAt = createStore<Readonly<Record<string, number>>>({})

export function restoreWrittenUnder(): void {
  writtenUnder.clear()
  try {
    for (const [key, ask] of Object.entries(JSON.parse(sessionStorage.getItem(KEPT) ?? "{}")))
      if (typeof ask === "string") writtenUnder.set(key, ask)
  } catch {}
}
restoreWrittenUnder()

export function wroteUnder(key: string, ask: string | null): void {
  if (ask === null) writtenUnder.delete(key)
  else writtenUnder.set(key, ask)
  try {
    sessionStorage.setItem(KEPT, JSON.stringify(Object.fromEntries(writtenUnder)))
  } catch {}
}

export function tellQuestionMoved(key: string): void {
  toldAt.set({ ...toldAt.get(), [key]: performance.now() })
}

function clearTold(key: string): void {
  if (!(key in toldAt.get())) return
  const { [key]: _told, ...rest } = toldAt.get()
  toldAt.set(rest)
}

export function useQuestionHold(key: string, empty: boolean, question: string | undefined) {
  useEffect(() => {
    const under = writtenUnder.get(key)
    if (empty) {
      if (under !== undefined) wroteUnder(key, null)
      clearTold(key)
    } else if (under === undefined || (under === NOT_KNOWN && question === "")) wroteUnder(key, question ?? NOT_KNOWN)
  }, [key, empty, question])
  return {
    moved: useStore(toldAt)[key] !== undefined,
    holds: (): boolean => {
      const under = writtenUnder.get(key)
      if (question !== undefined && under !== undefined && under !== question) {
        wroteUnder(key, question)
        tellQuestionMoved(key)
        return true
      }
      const told = toldAt.get()[key]
      if (told !== undefined && performance.now() - told < DOUBLE_PRESS_MS) {
        tellQuestionMoved(key)
        return true
      }
      clearTold(key)
      return false
    },
  }
}
