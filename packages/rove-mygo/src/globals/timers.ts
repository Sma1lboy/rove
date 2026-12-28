const G = globalThis as any

const timers = new Map<number, { fn: any; a: any[]; every: number }>()

let seq = 0

const arm = (fn: any, ms: any, a: any[], every: boolean) => {
  const id = ++seq
  ms = Math.max(0, +ms || 0)
  timers.set(id, { fn, a, every: every ? Math.max(4, ms) : -1 })
  G.__timer_after(id, ms)
  return id
}

G.setTimeout = (fn: any, ms?: any, ...a: any[]) => arm(fn, ms, a, false)

G.setInterval = (fn: any, ms?: any, ...a: any[]) => arm(fn, ms, a, true)

G.clearTimeout = G.clearInterval = (id: any) => {
  if (timers.delete(id)) G.__timer_cancel(id)
}

G.__timer = (id: number) => {
  const t = timers.get(id)
  if (!t) return
  if (t.every >= 0) G.__timer_after(id, t.every)
  else timers.delete(id)
  t.fn(...t.a)
}

G.setImmediate = (fn: any, ...a: any[]) => arm(fn, 0, a, false)

G.clearImmediate = G.clearTimeout

G.requestAnimationFrame = (fn: any) => arm(() => fn(performance.now()), 16, [], false)

G.cancelAnimationFrame = G.clearTimeout

G.requestIdleCallback = (fn: any) => arm(() => fn({ didTimeout: false, timeRemaining: () => 10 }), 50, [], false)

G.cancelIdleCallback = G.clearTimeout

G.queueMicrotask = (fn: any) =>
  void Promise.resolve()
    .then(fn)
    .catch((e) => console.error(e))

export {}
