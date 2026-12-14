const painted = new Set<string>()
const waiters = new Map<string, Set<() => void>>()

export function hasPainted(taskId: string): boolean {
  return painted.has(taskId)
}

export function whenPainted(taskId: string, fn: () => void): () => void {
  if (painted.has(taskId)) {
    fn()
    return () => {}
  }
  const waiting = waiters.get(taskId) ?? new Set()
  waiters.set(taskId, waiting)
  waiting.add(fn)
  return () => {
    waiting.delete(fn)
    if (waiting.size === 0 && waiters.get(taskId) === waiting) waiters.delete(taskId)
  }
}

export function notePainted(taskId: string): void {
  painted.add(taskId)
  const waiting = waiters.get(taskId)
  waiters.delete(taskId)
  for (const fn of waiting ?? []) fn()
}
