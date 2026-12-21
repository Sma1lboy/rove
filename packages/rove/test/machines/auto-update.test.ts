import type { MachineStatus } from "@sma1lboy/rove-client/machines/hub.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import type { MachineEntry } from "@sma1lboy/rove-core/machines/registry.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { type AutoUpdateDeps, startMachineAutoUpdate } from "../../src/machines/auto-update.ts"

const deck = { alias: "deck", host: "steamdeck.local" } as unknown as MachineEntry
const row = (version: string): MachineStatus => ({ alias: "deck", hostLabel: "deck", state: "online", version })

function start(overrides: Partial<AutoUpdateDeps>, version = "0.9.289") {
  const machines = createStateCell<readonly MachineStatus[]>([row(version)], "test.machines")
  const upgraded: string[] = []
  const stop = startMachineAutoUpdate(machines, {
    hubVersion: "0.9.293",
    enabled: () => true,
    head: async () => "0.9.293",
    entryOf: () => deck,
    busy: async () => false,
    upgrade: async (entry) => {
      upgraded.push(entry.alias)
      return { alias: entry.alias, from: version, to: "0.9.293", changed: true }
    },
    log: () => {},
    retryMs: 30,
    ...overrides,
  })
  return { machines, upgraded, stop }
}

describe("machine auto-update", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it("updates a machine that connects on an older build, once", async () => {
    const { machines, upgraded, stop } = start({})
    await vi.waitFor(() => expect(upgraded).toEqual(["deck"]))
    machines.set([row("0.9.289")])
    await vi.advanceTimersByTimeAsync(60)
    expect(upgraded).toEqual(["deck"])
    stop()
  })

  it("waits while a verb runs in that machine's daemon, then updates", async () => {
    let busy = true
    const { upgraded, stop } = start({ busy: async () => busy })
    await vi.advanceTimersByTimeAsync(0)
    expect(upgraded).toEqual([])
    busy = false
    await vi.advanceTimersByTimeAsync(30)
    expect(upgraded).toEqual(["deck"])
    stop()
  })

  it("leaves alone a machine that is newer, one this channel has nothing newer for, and everything when switched off", async () => {
    const newer = start({}, "0.9.300")
    const unpublished = start({ head: async () => "0.9.289" })
    const off = start({ enabled: () => false })
    await vi.advanceTimersByTimeAsync(60)
    expect([newer.upgraded, unpublished.upgraded, off.upgraded]).toEqual([[], [], []])
    newer.stop()
    unpublished.stop()
    off.stop()
  })
})
