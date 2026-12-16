export function relativeBuckets(absMs: number): { minutes: number; hours: number; days: number } {
  const minutes = Math.floor(absMs / 60_000)
  const hours = Math.floor(minutes / 60)
  return { minutes, hours, days: Math.floor(hours / 24) }
}

export function relativeAge(ms: number, nowMs: number = Date.now()): string {
  const delta = Math.max(0, nowMs - ms)
  const secs = Math.floor(delta / 1000)
  if (secs < 60) return `${secs}s`
  const { minutes, hours, days } = relativeBuckets(delta)
  if (minutes < 60) return `${minutes}m`
  if (hours < 24) return `${hours}h`
  return `${days}d`
}
