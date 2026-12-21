import { logClient } from "@sma1lboy/rove-daemon/client/client-log.ts"

export const STALL_HEARTBEAT_MS = 1000
export const STALL_THRESHOLD_MS = 2000

export function stallReport(
  gapMs: number,
  mem: { rss: number; heapUsed: number },
  heartbeatMs: number = STALL_HEARTBEAT_MS,
  thresholdMs: number = STALL_THRESHOLD_MS,
): string | null {
  const stallMs = gapMs - heartbeatMs
  if (stallMs < thresholdMs) return null
  const mb = (n: number) => Math.round(n / 1048576)
  return `event loop stalled ~${stallMs}ms — rss=${mb(mem.rss)}MB heapUsed=${mb(mem.heapUsed)}MB`
}

export function installEventLoopStallTelemetry(): () => void {
  let last = Date.now()
  const timer = setInterval(() => {
    const now = Date.now()
    const gap = now - last
    last = now
    const report = stallReport(gap, process.memoryUsage())
    if (report) logClient("stall", report)
  }, STALL_HEARTBEAT_MS)
  timer.unref?.()
  return () => clearInterval(timer)
}
