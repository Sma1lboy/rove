export function duration(ms: number): string {
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}ms`
  if (ms < 10_000) {
    const seconds = Math.round(ms / 100) / 10
    if (seconds < 10) return `${seconds.toFixed(1)}s`
  }
  const total = Math.round(ms / 1000)
  if (total < 60) return `${total}s`
  const minutes = Math.floor(total / 60)
  if (minutes < 60) return `${minutes}m ${String(total % 60).padStart(2, "0")}s`
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`
}

export function runFor(ms: number): string {
  const secs = Math.max(1, Math.floor(ms / 1000))
  return secs < 60 ? `${secs}s` : duration(secs * 1000)
}
