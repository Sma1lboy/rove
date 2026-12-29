import { createStore } from "../store.ts"
import { hasPainted } from "../terminal/term-painted.ts"

const FRESH_MS = 60_000
const TABLESS_MS = 700
const UNDRAWN_MS = 1500
const WORDS_MS = 20_000
const started = new Map<string, number>()

export function sessionStarting(taskId: string, now: number = Date.now()): void {
  started.set(taskId, now)
}

export const openingWords = createStore<Readonly<Record<string, string>>>({})

export function forgetWords(taskId: string): void {
  if (!(taskId in openingWords.get())) return
  const { [taskId]: _gone, ...rest } = openingWords.get()
  openingWords.set(rest)
}

export function openedWith(taskId: string, text: string): void {
  if (text.trim() === "") return
  openingWords.set({ ...openingWords.get(), [taskId]: text })
  setTimeout(() => forgetWords(taskId), WORDS_MS)
}

export function awaitsTerminal(taskId: string, now: number = Date.now()): boolean {
  const at = started.get(taskId)
  return at !== undefined && !hasPainted(taskId) && now - at < FRESH_MS
}

export function placeholderWait(hasTab: boolean, waited: number): number {
  return Math.max(0, (hasTab ? UNDRAWN_MS : TABLESS_MS) - waited)
}

let failedHere: string | null = null

export function failureShownHere(taskId: string | null): void {
  failedHere = taskId
}

export const showsFailureOf = (taskId: string): boolean => failedHere === taskId
