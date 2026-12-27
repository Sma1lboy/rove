import { keepSandboxAwake, sandboxesRoveStops, stopSandbox } from "@sma1lboy/rove-core/machines/sandbox.ts"
import { logDaemonInfo } from "@sma1lboy/rove-daemon/daemon/infra/crash-log.ts"
import type { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import type { TaskStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"

const CHECK_MS = 60_000
const RENEW_MS = 5 * 60_000
const IDLE_MS = 60 * 60_000
const SLEPT_MS = 3 * CHECK_MS

const DEFAULTS = { sandboxes: sandboxesRoveStops, renew: keepSandboxAwake, stop: stopSandbox }

const working = (status: TaskStatus | undefined): boolean =>
  status !== undefined &&
  (status.task.reason === "job" || [status.task, ...Object.values(status.tabs)].some((one) => one.kind === "running"))

export function startSandboxIdleWatch(
  bus: Pick<DaemonEventBus, "onPublish" | "latest">,
  deps: typeof DEFAULTS = DEFAULTS,
): () => void {
  const usedAt = new Map<string, number>()
  const triedAt = new Map<string, number>()
  let tickedAt = Date.now()

  const onlineMachines = (): Set<string> =>
    new Set(bus.latest("machines")?.machines.flatMap((row) => (row.state === "online" ? [row.alias] : [])))

  const machinesAtWork = (): Set<string> => {
    const here = bus.latest("row.status")?.tasks ?? {}
    const far = bus.latest("machines")
    const online = onlineMachines()
    const busy = new Set<string>()
    for (const task of bus.latest("task.snapshot")?.tasks ?? []) {
      const alias = task.workspace?.machine
      if (alias && working(here[task.id])) busy.add(alias)
    }
    for (const task of far?.tasks ?? []) {
      const alias = task.origin?.machineId
      if (alias && online.has(alias) && working(far?.live.status?.[task.id])) busy.add(alias)
    }
    return busy
  }

  const due = (alias: string, now: number): boolean => now - (triedAt.get(alias) ?? 0) >= RENEW_MS

  const attempt = (alias: string, now: number, what: "renew" | "stop"): void => {
    const log = (line: string) => logDaemonInfo("machines", `${alias}: ${line}`)
    const done = what === "renew" ? "a session is working in this sandbox: renewed" : "unused for an hour: stopped"
    void deps[what](alias).then(
      () => log(done),
      (err: unknown) => {
        if (what === "renew") triedAt.set(alias, now - RENEW_MS + CHECK_MS)
        log(`could not ${what} the sandbox: ${String(err)}`)
      },
    )
  }

  const renewBusy = (): Set<string> => {
    const now = Date.now()
    const busy = machinesAtWork()
    for (const alias of busy) usedAt.set(alias, now)
    const wanted = [...busy].filter((alias) => due(alias, now))
    if (wanted.length === 0) return busy
    const sandboxes = deps.sandboxes()
    for (const alias of wanted) {
      triedAt.set(alias, now)
      if (sandboxes.includes(alias)) attempt(alias, now, "renew")
    }
    return busy
  }

  const tick = (): void => {
    const now = Date.now()
    const slept = now - tickedAt > SLEPT_MS
    tickedAt = now
    const busy = renewBusy()
    const online = onlineMachines()
    for (const alias of usedAt.keys()) if (!online.has(alias) && !busy.has(alias)) usedAt.delete(alias)
    if (online.size === 0) return
    for (const alias of deps.sandboxes()) {
      if (busy.has(alias) || !online.has(alias)) continue
      const used = usedAt.get(alias)
      if (slept || used === undefined) usedAt.set(alias, now)
      else if (now - used >= IDLE_MS && due(alias, now)) {
        triedAt.set(alias, now)
        attempt(alias, now, "stop")
      }
    }
  }

  const offBus = bus.onPublish((event) => {
    if (event.channel === "row.status" || event.channel === "machines") renewBusy()
  })
  const timer = setInterval(tick, CHECK_MS)
  timer.unref?.()
  return () => {
    offBus()
    clearInterval(timer)
  }
}
