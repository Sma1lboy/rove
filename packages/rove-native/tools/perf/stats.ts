export interface Summary {
  n: number
  median: number
  p95: number
  min: number
  max: number
  mean: number
}

export function summarize(values: number[]): Summary {
  if (values.length === 0) return { n: 0, median: 0, p95: 0, min: 0, max: 0, mean: 0 }
  const s = [...values].sort((a, b) => a - b)
  const q = (p: number) => s[Math.min(s.length - 1, Math.floor((s.length - 1) * p))]
  const mean = s.reduce((a, b) => a + b, 0) / s.length
  return { n: s.length, median: q(0.5), p95: q(0.95), min: s[0], max: s[s.length - 1], mean }
}

export interface ProcSample {
  cpuSeconds: number
  rssKb: number
  pids: number[]
  mainRssKb: number
}

interface PsRow {
  pid: number
  ppid: number
  cpuSeconds: number
  rssKb: number
}

function parseCputime(s: string): number {
  if (!s || s === "?") return 0
  let days = 0
  let rest = s
  const dash = rest.indexOf("-")
  if (dash >= 0) {
    days = Number(rest.slice(0, dash))
    rest = rest.slice(dash + 1)
  }
  const parts = rest.split(":").map(Number)
  if (parts.some((n) => !Number.isFinite(n))) return 0
  if (parts.length === 3) return days * 86400 + parts[0] * 3600 + parts[1] * 60 + parts[2]
  if (parts.length === 2) return days * 86400 + parts[0] * 60 + parts[1]
  if (parts.length === 1) return days * 86400 + parts[0]
  return 0
}

function psRows(): PsRow[] {
  const out = Bun.spawnSync(["ps", "-Ao", "pid=,ppid=,time=,rss="], { stdout: "pipe", stderr: "ignore" })
  const rows: PsRow[] = []
  for (const line of out.stdout.toString().split("\n")) {
    const m = line.trim().split(/\s+/)
    if (m.length < 4) continue
    const pid = Number(m[0])
    const ppid = Number(m[1])
    if (!Number.isFinite(pid) || !Number.isFinite(ppid)) continue
    rows.push({ pid, ppid, cpuSeconds: parseCputime(m[2]), rssKb: Number(m[3]) || 0 })
  }
  return rows
}

export function sampleProcessTree(rootPid: number): ProcSample {
  const rows = psRows()
  const children = new Map<number, number[]>()
  const byPid = new Map<number, PsRow>()
  for (const r of rows) {
    byPid.set(r.pid, r)
    const list = children.get(r.ppid)
    if (list) list.push(r.pid)
    else children.set(r.ppid, [r.pid])
  }
  const pids: number[] = []
  const stack = [rootPid]
  const seen = new Set<number>()
  let cpuSeconds = 0
  let rssKb = 0
  while (stack.length > 0) {
    const pid = stack.pop()!
    if (seen.has(pid)) continue
    seen.add(pid)
    const row = byPid.get(pid)
    if (row) {
      pids.push(pid)
      cpuSeconds += row.cpuSeconds
      rssKb += row.rssKb
    }
    for (const c of children.get(pid) ?? []) stack.push(c)
  }
  return { cpuSeconds, rssKb, pids, mainRssKb: byPid.get(rootPid)?.rssKb ?? 0 }
}

export interface SampledUsage {
  seconds: number
  avgCpuPercent: number
  userCpuSeconds: number
  peakRssMb: number
  endRssMb: number
  mainRssMb: number
  processCount: number
}

export async function sampleUsage(rootPid: number, durationMs: number, intervalMs = 250): Promise<SampledUsage> {
  const startWall = performance.now()
  const start = sampleProcessTree(rootPid)
  let peakRss = start.rssKb
  let last = start
  const deadline = startWall + durationMs
  while (performance.now() < deadline) {
    await Bun.sleep(Math.min(intervalMs, Math.max(1, deadline - performance.now())))
    last = sampleProcessTree(rootPid)
    if (last.rssKb > peakRss) peakRss = last.rssKb
  }
  const seconds = (performance.now() - startWall) / 1000
  const userCpuSeconds = Math.max(0, last.cpuSeconds - start.cpuSeconds)
  return {
    seconds,
    avgCpuPercent: seconds > 0 ? (userCpuSeconds / seconds) * 100 : 0,
    userCpuSeconds,
    peakRssMb: peakRss / 1024,
    endRssMb: last.rssKb / 1024,
    mainRssMb: last.mainRssKb / 1024,
    processCount: last.pids.length,
  }
}

export class FrameRecorder {
  private last = 0
  private readonly times: number[] = []
  private started = 0
  private timer: ReturnType<typeof setInterval> | undefined

  constructor(
    private readonly signature: () => Promise<string>,
    private readonly pollMs = 2,
  ) {}

  start() {
    this.started = performance.now()
    this.last = 0
    let busy = false
    this.timer = setInterval(() => {
      if (busy) return
      busy = true
      void this.signature()
        .then((sig) => {
          if (sig !== this.lastSig) {
            this.lastSig = sig
            const now = performance.now()
            if (this.last > 0) this.times.push(now - this.last)
            this.last = now
          }
        })
        .catch(() => {})
        .finally(() => {
          busy = false
        })
    }, this.pollMs)
  }

  private lastSig = ""

  stop(): { intervals: number[]; elapsedMs: number } {
    clearInterval(this.timer)
    const elapsedMs = performance.now() - this.started
    return { intervals: this.times, elapsedMs }
  }
}

export interface FrameSummary extends Summary {
  dropped: number
  droppedPercent: number
  fpsMedian: number
}

export function summarizeFrames(intervals: number[], thresholdMs = 20): FrameSummary {
  const s = summarize(intervals)
  const dropped = intervals.filter((x) => x > thresholdMs).length
  return {
    ...s,
    dropped,
    droppedPercent: intervals.length > 0 ? (dropped / intervals.length) * 100 : 0,
    fpsMedian: s.median > 0 ? 1000 / s.median : 0,
  }
}

export function mb(kb: number): number {
  return Math.round((kb / 1024) * 10) / 10
}

export function ms(n: number): number {
  return Math.round(n * 10) / 10
}
