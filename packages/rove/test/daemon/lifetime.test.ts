import { DaemonLifetime, type LifetimeClient, type ScheduleFn } from "@sma1lboy/rove-daemon/daemon/runtime/lifetime.ts"
import { describe, expect, it, vi } from "vitest"

function manualClock(): { schedule: ScheduleFn; fire: () => void } {
  const pending: Array<{ fn: () => void; cancelled: boolean }> = []
  const schedule: ScheduleFn = (fn) => {
    const entry = { fn, cancelled: false }
    pending.push(entry)
    return () => {
      entry.cancelled = true
    }
  }
  return {
    schedule,
    fire: () => {
      for (const e of pending) if (!e.cancelled) e.fn()
    },
  }
}

const GUI: LifetimeClient = { subscribed: true, holdsLifetime: true }
const PANE: LifetimeClient = { subscribed: true, holdsLifetime: false }

function make(
  clients: LifetimeClient[],
  opts: { firstGuiGraceMs?: number; keepAlive?: () => boolean; resident?: boolean } = {},
) {
  const clock = manualClock()
  const onIdleStop = vi.fn()
  const lifetime = new DaemonLifetime({
    clients: () => clients,
    idleGraceMs: 50,
    ...opts,
    onIdleStop,
    schedule: clock.schedule,
    log: () => {},
  })
  return { lifetime, onIdleStop, clock, clients }
}

describe("DaemonLifetime", () => {
  it("markStopping cancels a pending grace and suppresses re-arm", () => {
    const { lifetime, onIdleStop, clock, clients } = make([GUI])
    clients.length = 0
    lifetime.clientDisconnected(true)
    lifetime.markStopping()
    expect(lifetime.isStopping()).toBe(true)
    clock.fire()
    expect(onIdleStop).not.toHaveBeenCalled()
    lifetime.clientDisconnected(true)
    clock.fire()
    expect(onIdleStop).not.toHaveBeenCalled()
  })

  it("firstGuiGraceMs: an autospawned daemon that never sees a gui self-stops", () => {
    const { onIdleStop, clock } = make([PANE], { firstGuiGraceMs: 100 })
    clock.fire()
    expect(onIdleStop).toHaveBeenCalledTimes(1)
  })

  it("firstGuiGraceMs: the first gui attach cancels the boot grace", () => {
    const { lifetime, onIdleStop, clock, clients } = make([], { firstGuiGraceMs: 100 })
    clients.push(GUI)
    lifetime.guiAttached()
    clock.fire()
    expect(onIdleStop).not.toHaveBeenCalled()
  })
})

describe("keep-alive hold", () => {
  it("keeps the daemon up with no gui attached", () => {
    const clients: LifetimeClient[] = [GUI]
    const { lifetime, onIdleStop, clock } = make(clients, { keepAlive: () => true })
    clients.length = 0
    lifetime.clientDisconnected(true)
    clock.fire()
    expect(onIdleStop).not.toHaveBeenCalled()
  })

  it("suppresses arming entirely rather than arming a timer it would veto", () => {
    const clients: LifetimeClient[] = [GUI]
    let held = true
    const { lifetime, onIdleStop, clock } = make(clients, { keepAlive: () => held })
    clients.length = 0
    lifetime.clientDisconnected(true)
    held = false
    clock.fire()
    expect(onIdleStop).not.toHaveBeenCalled()
  })

  it("re-checks a hold that appears while a grace timer is already pending", () => {
    const clients: LifetimeClient[] = [GUI]
    let held = false
    const { lifetime, onIdleStop, clock } = make(clients, { keepAlive: () => held })
    clients.length = 0
    lifetime.clientDisconnected(true)
    held = true
    clock.fire()
    expect(onIdleStop).not.toHaveBeenCalled()
  })

  it("self-stops via reevaluateIdle when the last hold is released", () => {
    const clients: LifetimeClient[] = [GUI]
    let held = true
    const { lifetime, onIdleStop, clock } = make(clients, { keepAlive: () => held })
    clients.length = 0
    lifetime.clientDisconnected(true)
    clock.fire()
    expect(onIdleStop).not.toHaveBeenCalled()

    held = false
    lifetime.reevaluateIdle()
    clock.fire()
    expect(onIdleStop).toHaveBeenCalledOnce()
  })

  it("resident: neither the last gui leaving nor the first-gui grace stops it", () => {
    const { lifetime, onIdleStop, clock, clients } = make([GUI], { firstGuiGraceMs: 100, resident: true })
    clients.length = 0
    lifetime.clientDisconnected(true)
    clock.fire()
    expect(onIdleStop).not.toHaveBeenCalled()
  })
})
