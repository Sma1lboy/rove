import { describe, expect, it, vi } from "vitest"

const discover = vi.hoisted(() => vi.fn(async () => ({ ok: false as const, code: "SSH_FAILED", message: "down" })))
vi.mock("@sma1lboy/rove-core/machines/discover.ts", () => ({ discoverMachine: discover, learnedFrom: () => ({}) }))

import { MachineHub } from "@sma1lboy/rove-client/machines/hub.ts"
import type { MachineEntry } from "@sma1lboy/rove-core/machines/registry.ts"

const box: MachineEntry = { alias: "box", host: "box", auth: { kind: "key" } }
const aliases = (hub: MachineHub) =>
  hub
    .machinesSignal()
    .get()
    .map((m) => m.alias)

describe("MachineHub.sync", () => {
  it("connects added machines, drops removed ones, and ignores learned fields", async () => {
    const hub = new MachineHub()
    hub.sync([box])
    expect(aliases(hub)).toEqual(["box"])
    await vi.waitFor(() => expect(discover).toHaveBeenCalledTimes(1))

    hub.sync([{ ...box, identity: { hostname: "h", homeDir: "/h", daemonPid: 1 } } as MachineEntry])
    expect(discover).toHaveBeenCalledTimes(1)

    hub.sync([{ ...box, port: 2222 } as MachineEntry])
    await vi.waitFor(() => expect(discover).toHaveBeenCalledTimes(2))

    hub.sync([{ ...box, port: 2222, label: "Studio" } as MachineEntry])
    expect(hub.machinesSignal().get()[0]).toMatchObject({ alias: "box", hostLabel: "Studio" })
    expect(discover).toHaveBeenCalledTimes(2)

    hub.sync([{ ...box, port: 2222, label: "Studio", checkedAt: "now" } as MachineEntry])
    await vi.waitFor(() => expect(discover).toHaveBeenCalledTimes(3))

    hub.sync([])
    expect(aliases(hub)).toEqual([])
    hub.dispose()
  })
})
