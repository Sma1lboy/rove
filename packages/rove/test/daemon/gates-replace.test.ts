import { rm } from "node:fs/promises"
import type { Gate } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { afterEach, describe, expect, it } from "vitest"
import { type Call, TASK, gatesHarness } from "./gates-fixtures.ts"

describe("re-asking a decision gate", () => {
  const dirs: string[] = []
  afterEach(async () => {
    for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
  })
  const setup = gatesHarness(dirs)
  const raise = (call: Call, over: Record<string, unknown> = {}) =>
    call(over.replaces ? "gate.replace" : "gate.raise", {
      taskId: TASK.id,
      tabId: "tab-2",
      question: "Ship the migration now?",
      options: [
        { key: "a", label: "ship now" },
        { key: "b", label: "wait for review" },
      ],
      recommended: "b",
      ...over,
    })

  it("a raise with --replaces swaps the open gate in one write, in its spot, and the old id can no longer be answered", async () => {
    const s = await setup()
    await raise(s.call, { group: "card-1" })
    await raise(s.call, { question: "Second?" })
    const pushes = s.published.length
    const { gate } = await raise(s.call, { question: "Ship it tonight?", replaces: "g-1", tabId: undefined })
    const pushed = s.published.slice(pushes).filter((p) => p.channel === "gates")
    expect(pushed).toHaveLength(1)
    expect((pushed[0]?.payload as { gates: Gate[] }).gates.map((g) => g.id)).toEqual(["g-2", "g-3"])
    expect(gate).toMatchObject({ id: "g-3", replaces: "g-1", tabId: "tab-2", group: "card-1" })
    expect(gate.createdAt).toBe(s.gates.get("g-1")?.createdAt)
    expect(s.gates.get("g-1")?.status).toBe("withdrawn")
    await expect(s.call("gate.answer", { gateId: "g-1", option: "a" })).rejects.toThrow(/GATE_NOT_OPEN/)
    expect(s.gates.get("g-3")?.status).toBe("open")
  })

  it("a gate keeps the look it was raised with, and an owner's change to it is stored and told to the engine", async () => {
    const s = await setup({ engine: "none" })
    await raise(s.call, { look: { hair: "bob" } })
    await raise(s.call)
    expect(s.gates.get("g-1")?.look).toEqual({ hair: "bob" })
    await s.call("gate.answer", { gateId: "g-1", option: "a", look: { hair: "twin" } })
    await s.call("gate.answer", { gateId: "g-2", option: "a", look: { hair: "twin" } })
    expect(s.gates.get("g-1")?.answer?.look).toEqual({ hair: "twin" })
    expect(s.gates.get("g-2")?.answer).not.toHaveProperty("look")
    const { text } = await s.call("gate.takeUndelivered", { taskId: TASK.id, tabId: "tab-2" })
    expect(text).toContain('Look picked on the card: {"hair":"twin"}')
    await expect(raise(s.call, { look: ["bob"] })).rejects.toThrow(/look must be an object/)
  })

  it("--replaces is refused, leaving every gate as it was, for answered, withdrawn, foreign, other-tab and held gates", async () => {
    const s = await setup({ engine: "none" })
    await raise(s.call)
    await raise(s.call)
    await raise(s.call)
    await s.call("gate.answer", { gateId: "g-1", option: "a" })
    await s.call("gate.withdraw", { gateId: "g-2" })
    await s.gates.raise({ taskId: "t2", question: "elsewhere" })
    await s.gates.raise({ taskId: TASK.id, tabId: "tab-2", question: "held", forward: "draft" })
    const before = JSON.stringify(s.gates.list({ status: "all" }))
    await expect(raise(s.call, { replaces: "g-1" })).rejects.toThrow(/GATE_NOT_OPEN/)
    await expect(raise(s.call, { replaces: "g-2" })).rejects.toThrow(/GATE_NOT_OPEN/)
    await expect(raise(s.call, { replaces: "g-4" })).rejects.toThrow(/GATE_NOT_REPLACEABLE.*another task/)
    await expect(raise(s.call, { replaces: "g-3", tabId: "tab-3" })).rejects.toThrow(/GATE_NOT_REPLACEABLE.*tab-2/)
    await expect(raise(s.call, { replaces: "g-5" })).rejects.toThrow(/GATE_NOT_REPLACEABLE.*held/)
    await expect(raise(s.call, { replaces: "g-99" })).rejects.toThrow(/GATE_NOT_FOUND/)
    expect(JSON.stringify(s.gates.list({ status: "all" }))).toBe(before)
  })

  it("an answer racing a replace: exactly one of them lands", async () => {
    for (const answerFirst of [true, false]) {
      const s = await setup({ engine: "none" })
      await raise(s.call)
      const answer = () => s.call("gate.answer", { gateId: "g-1", option: "a" })
      const swap = () => raise(s.call, { question: "Reworded?", replaces: "g-1" })
      const [a, r] = answerFirst
        ? await Promise.allSettled([answer(), swap()])
        : await Promise.allSettled([swap(), answer()]).then(([x, y]) => [y, x])
      expect([a.status, r.status].filter((x) => x === "fulfilled")).toHaveLength(1)
      expect(a.status).toBe(answerFirst ? "fulfilled" : "rejected")
      const open = s.gates.list().map((g) => g.id)
      expect(open).toEqual(a.status === "fulfilled" ? [] : ["g-2"])
      expect(s.gates.get("g-1")?.status).toBe(a.status === "fulfilled" ? "answered" : "withdrawn")
    }
  })

  it("a plain raise names an open gate asking the same question, and changes nothing", async () => {
    const s = await setup()
    await raise(s.call)
    await raise(s.call, { question: "Which region first?" })
    const twin = (await raise(s.call, {
      question: "Ship the migration now? (revised: after the backup)",
    })) as unknown as {
      sameQuestionOpen?: string[]
    }
    expect(twin.sameQuestionOpen).toEqual(["g-1"])
    const other = (await raise(s.call, { question: "Who reviews it?" })) as unknown as { sameQuestionOpen?: string[] }
    expect(other.sameQuestionOpen).toBeUndefined()
    expect(s.gates.list().map((g) => g.id)).toEqual(["g-1", "g-2", "g-3", "g-4"])
  })
})
