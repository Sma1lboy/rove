const target = process.env.ROVE_RENDER_PROFILE
export const renderProfileOn = Boolean(target)

const counts = new Map<string, number>()
const totals = new Map<string, number>()
let started = 0

function append(row: Record<string, number | string>): void {
  try {
    require("node:fs").appendFileSync(target as string, `${JSON.stringify(row)}\n`)
  } catch {}
}

function flush(): void {
  if (counts.size === 0) return
  const row: Record<string, number> = {
    t: Date.now(),
    pid: process.pid,
    sec: Math.round((Date.now() - started) / 1000),
  }
  for (const [k, n] of counts) {
    row[`${k}_n`] = n
    const ms = totals.get(k)
    if (ms !== undefined) row[`${k}_ms`] = +ms.toFixed(3)
  }
  counts.clear()
  totals.clear()
  append(row)
}

if (renderProfileOn) {
  started = Date.now()
  const timer = setInterval(flush, 1000)
  ;(timer as unknown as { unref?: () => void }).unref?.()
}

export function profileTick(stage: string, n = 1): void {
  if (!renderProfileOn) return
  counts.set(stage, (counts.get(stage) ?? 0) + n)
}

export function profileSpan<T>(stage: string, fn: () => T): T {
  if (!renderProfileOn) return fn()
  const t0 = performance.now()
  try {
    return fn()
  } finally {
    counts.set(stage, (counts.get(stage) ?? 0) + 1)
    totals.set(stage, (totals.get(stage) ?? 0) + (performance.now() - t0))
  }
}

const marked = new Set<string>()

export function profileMark(name: string): void {
  if (!renderProfileOn || marked.has(name)) return
  marked.add(name)
  const cpu = process.cpuUsage()
  append({
    t: Date.now(),
    pid: process.pid,
    mark: name,
    ms: +performance.now().toFixed(1),
    cpuMs: +((cpu.user + cpu.system) / 1000).toFixed(1),
  })
}
