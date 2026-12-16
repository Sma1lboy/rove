import { hasPainted } from "../terminal/term-painted.ts"

const FRESH_MS = 60_000
const TABLESS_MS = 700
const UNDRAWN_MS = 1500
const started = new Map<string, number>()

export function sessionStarting(taskId: string, now: number = Date.now()): void {
  started.set(taskId, now)
}

export function awaitsTerminal(taskId: string, now: number = Date.now()): boolean {
  const at = started.get(taskId)
  return at !== undefined && !hasPainted(taskId) && now - at < FRESH_MS
}

export function placeholderWait(hasTab: boolean, waited: number): number {
  return Math.max(0, (hasTab ? UNDRAWN_MS : TABLESS_MS) - waited)
}
