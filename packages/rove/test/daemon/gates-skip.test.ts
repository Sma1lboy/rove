import { rm } from "node:fs/promises"
import { join } from "node:path"
import { withoutSkipNotes } from "@sma1lboy/rove-core/bots/quiet.ts"
import { deferredGate } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { GATE_UNDO_MS } from "@sma1lboy/rove-daemon/daemon/contracts/gate-contracts.ts"
import { tellSkippedLater } from "@sma1lboy/rove-daemon/daemon/handlers/work/handlers-gates.ts"
import { GatesStore } from "@sma1lboy/rove-daemon/daemon/stores/gates-store.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { TASK, gatesHarness } from "./gates-fixtures.ts"

const AT = { taskId: TASK.id, tabId: "tab-2" }
const OPTIONS = [
  { key: "a", label: "yes" },
  { key: "b", label: "no" },
]

describe("a question the owner skips", () => {
  const dirs: string[] = []
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"], now: new Date("2026-10-12T00:00:00.000Z") })
  })
  afterEach(async () => {
    vi.useRealTimers()
    for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
  })
  const harness = gatesHarness(dirs)
  async function setup(connector?: string) {
    const s = await harness()
    const { orch } = s.ctx
    Object.assign(orch, { getTask: () => ({ ...TASK, ...(connector ? { connector } : {}) }) })
    await s.call("gate.raise", { ...AT, question: "Ship it?", options: OPTIONS })
    await s.call("gate.raise", { ...AT, question: "Which day?", options: OPTIONS })
    return s
  }
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)

  it("tells the Inbox which open questions were asked together", async () => {
    const s = await setup()
    await s.call("gate.raise", { ...AT, question: "Which size?", options: OPTIONS, group: "card" })
    expect((await s.rows()).map((row) => row.detail?.gate?.group)).toEqual([undefined, undefined, "card"])
  })

  it("leaves every list at once, stays gone after a restart, and can come back within the undo time", async () => {
    const s = await setup()
    await s.call("gate.skip", { gateIds: ["g-1", "g-2"] })
    expect([s.gates.active(), await s.rows()]).toEqual([[], []])
    const restarted = new GatesStore(join(s.dir, "gates.json"))
    await restarted.init()
    expect(restarted.active()).toEqual([])
    await wait(GATE_UNDO_MS - 1000)
    await s.call("gate.unskip", { gateIds: ["g-1", "g-2"] })
    expect(s.gates.active()).toMatchObject([{ status: "open" }, { status: "open" }])
    await wait(60_000)
    expect(s.delivered).toEqual([])
    await s.call("gate.answer", { gateId: "g-1", option: "a" })
    expect(s.delivered[0]?.text).toContain("Answer: a")
  })

  it.each([false, true])(
    "an ordinary session is told once that there is no answer (daemon restarted: %s)",
    async (again) => {
      const s = await setup()
      await s.call("gate.skip", { gateIds: ["g-1", "g-2"] })
      if (again) {
        vi.clearAllTimers()
        tellSkippedLater(s.ctx)
      }
      await wait(60_000)
      await vi.waitFor(() => expect(s.gates.toldLater()).toEqual([]))
      expect(s.delivered).toHaveLength(1)
      for (const id of ["g-1", "g-2"]) expect(s.delivered[0]?.text).toContain(`[ROVE GATE ${id} skipped]`)
      await expect(s.call("gate.unskip", { gateIds: ["g-1"] })).rejects.toThrow("GATE_NOT_OPEN")
    },
  )

  it("a bot is not woken; its next message tells it", async () => {
    const s = await setup("bot")
    await s.call("gate.skip", { gateIds: ["g-1", "g-2"] })
    await wait(60_000)
    expect(s.delivered).toEqual([])
    const { text } = await s.call("gate.takeUndelivered", AT)
    expect(text).toContain("[ROVE GATE g-1 skipped] Ship it?")
    expect(withoutSkipNotes(`${text}\n\nGood morning`)).toBe("Good morning")
  })

  it("a permission card and a message held for the owner cannot be skipped", async () => {
    const s = await setup()
    const card = { id: "p", title: "Run rm?", body: [], options: [{ key: "allow", label: "Allow" }] }
    await s.call("gate.raise", { ...AT, ...deferredGate(card) })
    await s.call("gate.raise", { ...AT, question: "Let it in?", options: OPTIONS, forward: "hello" })
    for (const id of ["g-3", "g-4"])
      await expect(s.call("gate.skip", { gateIds: ["g-1", id] })).rejects.toThrow("GATE_NOT_SKIPPABLE")
    expect(s.gates.active()).toHaveLength(4)
  })
})
