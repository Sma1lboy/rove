export const ABSENT_MS = 5_000

const hosts = new Map<string, { emptySince?: number }>()

export function settledList<T>(homeDir: string | undefined, sessions: readonly T[], now = Date.now()): boolean {
  const home = homeDir ?? ""
  if (sessions.length > 0) {
    hosts.set(home, {})
    return true
  }
  const seen = hosts.get(home)
  if (!seen) return true
  seen.emptySince ??= now
  if (now - seen.emptySince < ABSENT_MS) return false
  hosts.delete(home)
  return true
}
