import { rm } from "node:fs/promises"
import { askQuestions } from "@sma1lboy/rove-core/engine/adapters/codex-local/headless.ts"
import { createControlDispatch, takeLine } from "@sma1lboy/rove-core/engine/headless/host-control.ts"
import {
  type HostTurnState,
  createHeadlessHostBridge,
  createHostIO,
  createLiveState,
} from "@sma1lboy/rove-core/engine/headless/host-runtime.ts"
import {
  ASK_DEFERRED,
  ASK_IN_WORDS,
  ASK_REPLIED,
  ASK_SAID,
  type HeadlessAsk,
  askSteps,
  deferredGate,
  replyKey,
} from "@sma1lboy/rove-core/engine/headless/live.ts"
import { afterEach, describe, expect, it, vi } from "vitest"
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
      if (!card.steps) keep(card)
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
      titles.map((title) => ({ title, options, label: title.split(" ")[1] })),
      (key) => key === ASK_REPLIED,
    )
    await h.settled()
    expect(keys).toEqual(["0", ASK_REPLIED, undefined, undefined])
    expect((await s.call("gate.list")).gates.map((g) => g.header)).toEqual(["size?", "font?", "name?"])
    expect((await s.call("gate.list")).gates.map((g) => g.question).sort()).toEqual([...unanswered].sort())
    expect(new Set((await s.call("gate.list")).gates.map((g) => g.group))).toEqual(new Set(["toolu_1"]))
    const name = (await s.call("gate.list")).gates.find((g) => g.question === "Which name?")
    await s.call("gate.answer", { gateId: name?.id, option: "2", by: "bridge" })
    expect(s.delivered[0]?.text).toContain(`[ROVE GATE ${name?.id} answered] Which name?\nAnswer: 2 — B`)
  })

  it("shows a link in a question by its name, and never rewrites what a permission request says", () => {
    const title = "[Launch post](rove://file//tmp/post.md) is ready. Go on?"
    expect(deferredGate({ id: "q", title, body: [], options: [], question: true })).toMatchObject({
      question: "Launch post is ready. Go on?",
      context: "[Launch post](rove://file//tmp/post.md)",
    })
    expect(deferredGate({ id: "p", title, body: [], options: [] }).question).toBe(title)
  })

  it("a reply the owner types in the chat answers the question: nothing is kept open, and an approval is never answered by text", async () => {
    const s = await setup()
    const kept: HeadlessAsk[] = []
    const asked: HeadlessAsk[] = []
    const typed = {
      ask: async (card: HeadlessAsk) => {
        asked.push(card)
        return asked.length === 1 ? "0" : replyKey(card, true)
      },
      keep: (card: HeadlessAsk) => void kept.push(card),
    }
    const cards = titles.map((title) => ({ title, options }))
    expect(await askSteps(typed, "toolu_2", cards, (key) => !/^\d+$/.test(key))).toEqual([
      "0",
      ASK_SAID,
      undefined,
      undefined,
    ])
    expect(kept).toEqual([])
    expect((await s.call("gate.list")).gates).toEqual([])
    asked.length = 0
    const questions = titles.map((question) => ({ id: question, question, options: [{ label: "A", description: "" }] }))
    const result = (await askQuestions(typed, "item_2", questions)) as {
      answers: Record<string, { answers: string[] }>
    }
    expect(result.answers["Which colour?"]).toEqual({ answers: ["A"] })
    for (const q of unanswered) expect(result.answers[q]).toEqual({ answers: [ASK_IN_WORDS] })
    expect(kept).toEqual([])
    const approval: HeadlessAsk = { id: "toolu_3", title: "Allow Bash?", body: ["rm -rf build"], options: [] }
    expect(replyKey(approval, true)).toBe(ASK_REPLIED)
    expect(replyKey({ question: true }, false)).toBe(ASK_REPLIED)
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

describe("a question set aside because the message was not written for it", () => {
  async function engine() {
    const s = await setup()
    const raised: Promise<unknown>[] = []
    const reporter = {
      report: async () => {},
      raiseGate: (gate: object) => {
        const kept = s.call("gate.raise", { taskId: TASK.id, tabId: "tab-1", ...gate, report: false }).then(() => true)
        raised.push(kept)
        return kept
      },
    } as never
    const read: string[] = []
    const live = createLiveState("claude", [], null)
    const turn = { sessionId: "", stops: 0, answer: null, accept: () => {} } as unknown as HostTurnState
    turn.submit = (text) => void read.push(text)
    vi.spyOn(process.stdout, "write").mockReturnValue(true)
    const bridge = createHeadlessHostBridge({
      engine: "claude",
      cwd: "/",
      io: createHostIO("Claude"),
      live,
      reporter,
      turn,
      report: () => {},
    })
    const control = createControlDispatch({ ...bridge, live, turn } as never)
    const send = (op: object) => control(JSON.stringify(op))
    const ask = (id: string) => bridge.host.ask({ id, title: `${id}?`, body: [], options, question: true })
    const type = (text: string) => takeLine({ live, turn, defer: bridge.defer }, text)
    const open = async () => {
      await Promise.all(raised)
      return (await s.call("gate.list")).gates
    }
    return { ...s, send, ask, type, open, read, live }
  }
  const options = [
    { key: "0", label: "A" },
    { key: "1", label: "B" },
  ]
  afterEach(() => vi.restoreAllMocks())

  it.each([
    ["an older message that was already on its way", { op: "answer", id: "B", key: ASK_REPLIED }],
    ["words written under the question before it", { op: "reply", text: "blue", own: true, ask: "A" }],
  ])("%s lets the engine go on, and the Inbox answer reaches it later", async (_name, op) => {
    const e = await engine()
    const waiting = e.ask("B")
    e.send(op)
    expect(await waiting).toBe(ASK_REPLIED)
    const [gate] = await e.open()
    expect(gate?.question).toBe("B?")

    const next = e.ask("C")
    expect((await e.call("gate.answer", { gateId: gate?.id, option: "2", by: "bridge" })).delivered).toBe(true)
    e.type(e.delivered[0]?.text ?? "")
    expect(e.read.at(-1)).toContain(`[ROVE GATE ${gate?.id} answered] B?\nAnswer: 2 — B`)
    expect(await next).toBe(ASK_REPLIED)
    expect((await e.open()).map((g) => g.question)).toEqual(["C?"])
  })

  it("words written under the open question still answer it", async () => {
    const e = await engine()
    const waiting = e.ask("B")
    e.send({ op: "reply", text: "blue", own: true, ask: "B" })
    expect(await waiting).toBe(ASK_SAID)
    expect(e.read).toEqual(["blue"])
    expect(await e.open()).toEqual([])
  })
})
