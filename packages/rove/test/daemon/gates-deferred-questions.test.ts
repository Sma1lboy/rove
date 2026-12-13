import { rm } from "node:fs/promises"
import { askQuestions } from "@sma1lboy/rove-core/engine/codex-local/headless.ts"
import {
  ASK_DEFERRED,
  ASK_REPLIED,
  type HeadlessAsk,
  askSteps,
  deferredGate,
} from "@sma1lboy/rove-core/engine/headless/live.ts"
import { afterEach, describe, expect, it } from "vitest"
import { type Call, TASK, gatesHarness } from "./gates-fixtures.ts"

const dirs: string[] = []
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
})
const setup = gatesHarness(dirs)

describe("a message interrupting a multi-question card", () => {
  const titles = ["Which colour?", "Which size?", "Which font?", "Which name?"]
  const options = [
    { key: "0", label: "A" },
    { key: "1", label: "B" },
  ]
  const host = (call: Call) => {
    const raised: Promise<unknown>[] = []
    const keep = (card: HeadlessAsk) =>
      void raised.push(call("gate.raise", { taskId: TASK.id, tabId: "tab-2", ...deferredGate(card), report: false }))
    let asked = 0
    const ask = async (card: HeadlessAsk) => {
      if (++asked === 1) return "0"
      keep(card)
      return ASK_REPLIED
    }
    return { host: { ask, keep }, settled: () => Promise.all(raised) }
  }
  const unanswered = titles.slice(1)

  it("keeps every unanswered question open as a decision, and a later answer reaches the bot", async () => {
    const s = await setup()
    const h = host(s.call)
    const keys = await askSteps(
      h.host,
      "toolu_1",
      titles.map((title) => ({ title, options })),
      (key) => key === ASK_REPLIED,
    )
    await h.settled()
    expect(keys).toEqual(["0", ASK_REPLIED, undefined, undefined])
    expect((await s.call("gate.list")).gates.map((g) => g.question).sort()).toEqual([...unanswered].sort())
    expect(new Set((await s.call("gate.list")).gates.map((g) => g.group))).toEqual(new Set(["toolu_1"]))
    const name = (await s.call("gate.list")).gates.find((g) => g.question === "Which name?")
    await s.call("gate.answer", { gateId: name?.id, option: "2", by: "bridge" })
    expect(s.delivered[0]?.text).toContain(`[ROVE GATE ${name?.id} answered] Which name?\nAnswer: 2 — B`)
  })

  it("tells Codex the unanswered questions are kept, not answered empty", async () => {
    const s = await setup()
    const h = host(s.call)
    const questions = titles.map((question) => ({
      id: question,
      question,
      options: options.map(({ label }) => ({ label, description: "" })),
    }))
    const result = (await askQuestions(h.host, "item_1", questions)) as {
      answers: Record<string, { answers: string[] }>
    }
    await h.settled()
    expect(result.answers["Which colour?"]).toEqual({ answers: ["A"] })
    for (const q of unanswered) expect(result.answers[q]).toEqual({ answers: [ASK_DEFERRED] })
    expect((await s.call("gate.list")).gates).toHaveLength(3)
  })
})
