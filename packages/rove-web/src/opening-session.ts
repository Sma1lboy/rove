import { hasPainted } from "./term-painted.ts"

const FRESH_MS = 60_000
const started = new Set<string>()

export function sessionStarting(taskId: string): void {
  started.add(taskId)
}

export function awaitsTerminal(
  task: { readonly id: string; readonly createdAt?: string },
  now: number = Date.now(),
): boolean {
  return started.has(task.id) && !hasPainted(task.id) && now - Date.parse(task.createdAt ?? "") < FRESH_MS
}
