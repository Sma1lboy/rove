const SUPPRESS_MS = 15_000

const closedAt = new Map<string, number>()

function tabKeyOf(key: string): string {
  return key.split("::").slice(0, 2).join("::")
}

export function noteClosedPtyKey(key: string, now = Date.now()): void {
  closedAt.set(tabKeyOf(key), now)
}

export function isRecentlyClosedPtyKey(key: string, now = Date.now()): boolean {
  const tabKey = tabKeyOf(key)
  const at = closedAt.get(tabKey)
  if (at === undefined) return false
  if (now - at > SUPPRESS_MS) {
    closedAt.delete(tabKey)
    return false
  }
  return true
}
