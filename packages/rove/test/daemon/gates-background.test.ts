import { rm } from "node:fs/promises"
import { join } from "node:path"
import {
  type DaemonHandlerContext,
  createDaemonHandlerRegistry,
  dispatchDaemonRequest,
} from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import { GatesStore } from "@sma1lboy/rove-daemon/daemon/stores/gates-store.ts"
import { afterEach, describe, expect, it, vi } from "vitest"
import { TASK, gatesHarness } from "./gates-fixtures.ts"

const OWED = { taskId: TASK.id, tabId: "tab-2" }

describe("an answer sent after the caller has moved on", () => {
  const dirs: string[] = []
  afterEach(async () => {
    for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
  })
  const setup = gatesHarness(dirs)
  const restarted = async (dir: string) => {
    const gates = new GatesStore(join(dir, "gates.json"))
    await gates.init()
    return gates
  }

  async function answered(end: "lands" | "engine gone" = "lands") {
    const s = await setup()
    const runtime = s.ctx.runtime as unknown as Record<string, unknown>
    const land = runtime.deliverPromptToLiveEngineTabDetailed as (t: object, text: string) => Promise<unknown>
    const paste = Promise.withResolvers<void>()
    const begun = vi.fn()
    runtime.deliverPromptToLiveEngineTabDetailed = async (t: object, text: string) => {
      begun()
      await paste.promise
      return end === "lands" ? land(t, text) : { outcome: "no-session" }
    }
    await s.call("gate.raise", {
      ...OWED,
      question: "Ship it?",
      options: [
        { key: "a", label: "yes" },
        { key: "b", label: "no" },
      ],
    })
    const reply = await s.call("gate.answer", { gateId: "g-1", option: "a", background: true })
    const settle = () => vi.waitFor(() => expect(s.gates.get("g-1")?.sending).toBeUndefined())
    return { ...s, runtime, land, paste, begun, reply, settle }
  }

  it("is saved before the reply, leaves the lists while it travels, and arrives once", async () => {
    const s = await answered()
    expect(s.reply).toMatchObject({ delivered: false, pending: true, gate: { answer: { option: "a" } } })
    expect(s.gates.active()).toEqual([])
    expect(await s.rows()).toEqual([])
    await vi.waitFor(() => expect(s.begun).toHaveBeenCalled())
    expect((await s.call("gate.takeUndelivered", OWED)).text).toBeNull()
    await expect(s.call("gate.resend", { gateId: "g-1" })).rejects.toThrow("already being sent")
    await expect(s.call("gate.withdraw", { gateId: "g-1" })).rejects.toThrow("already being sent")
    s.paste.resolve()
    await s.settle()
    expect(s.gates.get("g-1")?.handoff).toBe("delivered")
    expect(s.delivered).toHaveLength(1)
    await expect(s.call("gate.resend", { gateId: "g-1" })).rejects.toThrow("no answer waiting")
  })

  it("an engine that quit before it arrived leaves it owed, and sending again delivers it once", async () => {
    const s = await answered("engine gone")
    s.paste.resolve()
    await vi.waitFor(() => expect(s.gates.active()).toHaveLength(1))
    expect(s.gates.active()[0]).toMatchObject({ status: "answered", handoff: "undelivered", answer: { option: "a" } })
    expect(s.gates.active()[0]?.unsure).toBeUndefined()
    s.runtime.deliverPromptToLiveEngineTabDetailed = s.land
    await s.call("gate.resend", { gateId: "g-1" })
    await vi.waitFor(() => expect(s.gates.get("g-1")?.handoff).toBe("delivered"))
    expect(s.delivered).toHaveLength(1)
    expect(s.gates.active()).toEqual([])
  })

  it("a message already carrying it and a press on Send again do not both send it", async () => {
    const s = await answered("engine gone")
    s.paste.resolve()
    await vi.waitFor(() => expect(s.gates.active()).toHaveLength(1))
    expect((await s.call("gate.takeUndelivered", OWED)).gateIds).toEqual(["g-1"])
    await expect(s.call("gate.resend", { gateId: "g-1" })).rejects.toThrow("already being sent")
  })

  it("a daemon that stops before the paste keeps the answer for the next message", async () => {
    const s = await setup()
    await s.call("gate.raise", { ...OWED, question: "Ship it?" })
    await s.gates.answer("g-1", { text: "go", by: "bridge", claim: true })
    const gates = await restarted(s.dir)
    expect(gates.active()).toMatchObject([{ id: "g-1", handoff: "undelivered", answer: { text: "go" } }])
    expect(gates.undeliveredFor(TASK.id, "tab-2").map((g) => g.id)).toEqual(["g-1"])
  })

  it("a daemon that stops during the paste says it may have arrived, and only a press sends it again", async () => {
    const s = await answered("engine gone")
    await vi.waitFor(() => expect(s.begun).toHaveBeenCalled())
    const gates = await restarted(s.dir)
    expect(gates.active()).toMatchObject([{ id: "g-1", handoff: "undelivered", unsure: true }])
    expect(gates.undeliveredFor(TASK.id, "tab-2")).toEqual([])

    s.paste.resolve()
    await s.settle()
    const again = { ...s.ctx, gates } as DaemonHandlerContext
    s.runtime.deliverPromptToLiveEngineTabDetailed = s.land
    await dispatchDaemonRequest(createDaemonHandlerRegistry(), "gate.resend", { gateId: "g-1" }, again)
    await vi.waitFor(() => expect(gates.get("g-1")?.handoff).toBe("delivered"))
    expect(gates.get("g-1")?.unsure).toBeUndefined()
    expect(s.delivered).toHaveLength(1)
  })
})
