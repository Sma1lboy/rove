import { rm } from "node:fs/promises"
import { join } from "node:path"
import { watchWaitingAnswers } from "@sma1lboy/rove-daemon/daemon/handlers/work/handlers-gates.ts"
import { GatesStore } from "@sma1lboy/rove-daemon/daemon/stores/gates-store.ts"
import { afterEach, describe, expect, it, vi } from "vitest"
import { TASK, gatesHarness } from "./gates-fixtures.ts"

const target = { taskId: TASK.id, tabId: "tab-2" }
const answer = { gateId: "g-1", text: "Paris", by: "bridge" }

describe("delivery to the conversation that asked", () => {
  const dirs: string[] = []
  const setup = gatesHarness(dirs)
  afterEach(async () => {
    vi.useRealTimers()
    for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
  })

  async function asked() {
    const s = await setup()
    await s.call("gate.raise", { ...target, question: "Which city?" })
    const send = vi.spyOn(s.ctx.runtime, "deliverPromptToLiveEngineTabDetailed")
    const reopen = vi.fn<NonNullable<typeof s.ctx.runtime.reopenTab>>().mockResolvedValue("reopened")
    s.ctx.runtime.reopenTab = reopen
    return { ...s, send, reopen }
  }

  it("claims one answer across two presses and a concurrent ordinary send during recovery", async () => {
    const s = await asked()
    s.send.mockResolvedValueOnce({ outcome: "no-engine", tabId: target.tabId })
    const ready = Promise.withResolvers<"reopened">()
    s.reopen.mockReturnValueOnce(ready.promise)
    const first = s.call("gate.answer", answer)
    await vi.waitFor(() => expect(s.reopen).toHaveBeenCalledTimes(1))
    expect(s.reopen).toHaveBeenCalledWith(s.ctx.daemon.socketPath, target.taskId, target.tabId)
    await expect(s.call("gate.answer", { ...answer, by: "tui" })).rejects.toThrow("GATE_NOT_OPEN")
    await expect(s.call("gate.resend", answer)).rejects.toThrow("already being sent")
    expect((await s.call("gate.takeUndelivered", target)).text).toBeNull()
    ready.resolve("reopened")
    expect((await first).delivered).toBe(true)
    expect(s.delivered).toEqual([{ tabId: target.tabId, text: "[ROVE GATE g-1 answered] Which city?\nAnswer: Paris" }])
    expect(s.send.mock.calls[1]?.[0]).toMatchObject({ guarded: true, tabId: target.tabId })
  })

  it("shows why recovery failed and keeps a single retry visible until the paste finishes", async () => {
    const s = await asked()
    s.send.mockResolvedValue({ outcome: "no-session" })
    s.reopen.mockRejectedValueOnce(new Error("missing conversation"))
    const res = await s.call("gate.answer", answer)
    expect(res.gate.wait).toEqual({ reason: "failed", detail: "missing conversation" })
    const ready = Promise.withResolvers<"reopened">()
    s.reopen.mockReturnValueOnce(ready.promise)
    const results = await Promise.allSettled([s.call("gate.resend", answer), s.call("gate.resend", answer)])
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1)
    await vi.waitFor(() => expect(s.reopen).toHaveBeenCalledTimes(2))
    expect(s.gates.active()).toMatchObject([{ sending: true, answer: { text: "Paris" } }])
    s.send.mockRestore()
    ready.resolve("reopened")
    await vi.waitFor(() => expect(s.gates.active()).toEqual([]))
    expect(s.delivered).toHaveLength(1)
  })

  it.each(["busy", "draft", "awaiting-permission"] as const)(
    "waits through %s even across a restart",
    async (outcome) => {
      const s = await asked()
      const wait = outcome === "awaiting-permission" ? { reason: "menu", detail: "Trust folder" } : { reason: outcome }
      s.send.mockResolvedValueOnce(outcome === "awaiting-permission" ? { outcome, needs: "Trust folder" } : { outcome })
      expect((await s.call("gate.answer", answer)).gate.wait).toEqual(wait)
      expect((await s.rows())[0]?.detail?.gate).toMatchObject({ undelivered: true, wait })
      const gates = new GatesStore(join(s.dir, "gates.json"))
      await gates.init()
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
      const work: Promise<void>[] = []
      const close = watchWaitingAnswers({ ...s.ctx, gates, track: (p) => work.push(p) })
      try {
        await vi.advanceTimersByTimeAsync(60_000)
        await Promise.all(work)
        expect(gates.get("g-1")).toMatchObject({ handoff: "delivered" })
        expect(gates.get("g-1")?.wait).toBeUndefined()
        expect(s.delivered).toHaveLength(1)
        expect(s.reopen).not.toHaveBeenCalled()
      } finally {
        close()
      }
    },
  )

  it("does not type into an active turn or a menu and sends on idle", async () => {
    const s = await asked()
    const state = vi.spyOn(s.ctx.activity, "stateOf").mockReturnValue("running")
    expect((await s.call("gate.answer", answer)).gate.wait).toEqual({ reason: "busy" })
    state.mockReturnValue("permission_needed")
    await s.call("gate.resend", answer)
    await vi.waitFor(() => expect(s.gates.get("g-1")?.wait).toEqual({ reason: "menu", detail: "Approve changes" }))
    expect(s.delivered).toEqual([])
    const close = watchWaitingAnswers(s.ctx)
    try {
      state.mockReturnValue("idle")
      s.bus.publish("engine-state", { ...target, state: "idle", at: Date.now() })
      await vi.waitFor(() => expect(s.gates.get("g-1")?.handoff).toBe("delivered"), { timeout: 3000 })
      expect(s.delivered).toHaveLength(1)
      expect(s.reopen).not.toHaveBeenCalled()
    } finally {
      close()
    }
  })

  it("never reopens a stopped session on a background retry", async () => {
    const s = await asked()
    s.send.mockResolvedValueOnce({ outcome: "draft" }).mockResolvedValueOnce({ outcome: "no-session" })
    await s.call("gate.answer", answer)
    const close = watchWaitingAnswers(s.ctx)
    try {
      s.bus.publish("engine-state", { ...target, state: "idle", at: Date.now() })
      await vi.waitFor(() => expect(s.gates.get("g-1")?.wait?.reason).toBe("stopped"), { timeout: 3000 })
      expect(s.reopen).not.toHaveBeenCalled()
      expect(s.delivered).toEqual([])
    } finally {
      close()
    }
  })

  it("keeps the highlighted option when the resumed conversation starts at a menu", async () => {
    const s = await asked()
    s.send.mockResolvedValueOnce({ outcome: "no-session" })
    s.reopen.mockRejectedValueOnce(
      Object.assign(new Error("at menu"), { code: "AWAITING_PERMISSION", data: { needs: "Sign in" } }),
    )
    expect((await s.call("gate.answer", answer)).gate.wait).toEqual({ reason: "menu", detail: "Sign in" })
    expect(s.send).toHaveBeenCalledTimes(1)
    expect(s.delivered).toEqual([])
  })

  it("leaves a closed or archived conversation alone", async () => {
    const s = await asked()
    s.send.mockResolvedValue({ outcome: "no-engine", tabId: target.tabId })
    s.reopen.mockResolvedValue("closed")
    expect((await s.call("gate.answer", answer)).gate.wait).toEqual({ reason: "closed" })
    vi.spyOn(s.ctx.orch, "getTask").mockReturnValue({ ...TASK, archived: true })
    await s.call("gate.resend", answer)
    await vi.waitFor(() => expect(s.gates.get("g-1")?.wait).toEqual({ reason: "archived" }))
    expect(s.send).toHaveBeenCalledTimes(1)
    expect(s.reopen).toHaveBeenCalledTimes(1)
    expect(s.delivered).toEqual([])
  })
})
