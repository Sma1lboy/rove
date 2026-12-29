import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { executeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { resetVerifiedSelfSession, verifiedSelfSession } from "@sma1lboy/rove-api/cli/api/runtime/dispatcher.ts"
import { followUpsPath } from "@sma1lboy/rove-core/engine/headless/follow-ups.ts"
import { handOver } from "@sma1lboy/rove-core/engine/headless/hand-over.ts"
import { createControlDispatch } from "@sma1lboy/rove-core/engine/headless/host-control.ts"
import {
  type HostTurnState,
  createHeadlessHostBridge,
  createHostIO,
  createLiveState,
} from "@sma1lboy/rove-core/engine/headless/host-runtime.ts"
import {
  ASK_REPLIED,
  ASK_SAID,
  headlessControlPath,
  headlessLivePath,
} from "@sma1lboy/rove-core/engine/headless/live.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { FakeClient, recordingDelivery, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

beforeEach(() => {
  vi.stubEnv("ROVE_HOME_DIR", mkdtempSync(`${tmpdir()}/rove-confirmed-`))
  vi.spyOn(process.stdout, "write").mockReturnValue(true)
})
afterEach(() => {
  resetVerifiedSelfSession()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

function bot() {
  const read: string[] = []
  const kept: string[] = []
  const live = createLiveState("claude", [], headlessLivePath("t1", "tab-1"))
  const turn = { sessionId: "", stops: 0, answer: null, accept: () => {} } as unknown as HostTurnState
  turn.submit = (text) => void read.push(text)
  const raiseGate = async ({ question }: { question: string }) => kept.push(question)
  const reporter = { report: async () => {}, raiseGate } as never
  const io = createHostIO("Claude")
  const bridge = createHeadlessHostBridge({
    engine: "claude",
    cwd: "/",
    followUpsPath: followUpsPath("t1", "tab-1"),
    io,
    live,
    reporter,
    turn,
    report: () => {},
  })
  const control = createControlDispatch({ ...bridge, live, turn } as never)
  live.set({ took: [] })
  live.writeNow()
  const path = headlessControlPath("t1", "tab-1")
  let seen = 0
  const arrived = () =>
    vi.waitFor(() => {
      const lines = readFileSync(path, "utf8").trim().split("\n")
      expect(lines.length).toBeGreaterThan(seen)
      return lines
    })
  return {
    read,
    kept,
    arrived,
    show: live.writeNow,
    drain: bridge.pending.drain,
    work: (working: boolean) => {
      live.set({ working })
      live.writeNow()
    },
    ask: (id: string) => bridge.host.ask({ id, title: `${id}?`, body: [], options: [], question: true }),
    take: async () => {
      const lines = await arrived()
      for (const line of lines.slice(seen)) control(line)
      seen = lines.length
      live.writeNow()
    },
  }
}

let reopening: number | undefined

function send(params: Record<string, string | boolean>, once = "k1") {
  const client = new FakeClient({
    "tabs.get": () => ({ state: { tabs: [{ kind: "engine", id: "tab-1", reopening }] } }),
    "task.get": () => ({ task: taskFixture({ id: "t1", vendor: "claude" }) }),
    "send.check": () => ({ awaiting: [], settleMs: 0 }),
  })
  const pasted = recordingDelivery()
  const reply = executeVerb(
    "send",
    { params: { "task-id": "t1", tab: "tab-1", prompt: "the blue one", ...params } },
    { client, runtime: stubRuntime({ deliverPrompt: pasted.deliver }), once },
  )
  return { reply, client, pasted: pasted.calls }
}

it("a question that opens just before the message arrives does not take it as its answer", async () => {
  const host = bot()
  const { reply, pasted } = send({ ask: "none" })
  await host.arrived()
  const answered = vi.fn()
  void host.ask("B").then(answered)
  await host.take()
  expect(await reply).toMatchObject({ ok: false, error: { code: "QUESTION_CHANGED" } })
  expect([host.read, host.kept, pasted, answered.mock.calls]).toEqual([[], [], [], []])
})

it("a message from another session that meets a new question is read, and the question stays for the owner", async () => {
  const host = bot()
  const { reply } = send({})
  await host.arrived()
  const answer = host.ask("B")
  await host.take()
  expect(await reply).toMatchObject({ ok: true, result: { delivered: true } })
  expect(await answer).toBe(ASK_REPLIED)
  expect([host.read, host.kept]).toEqual([["the blue one"], ["B?"]])
})

it("an answer sent again after the next question came up is still one answer, and still delivered", async () => {
  const host = bot()
  const first = host.ask("A")
  const one = send({ ask: "any" })
  await host.take()
  expect(await one.reply).toMatchObject({ ok: true })
  expect(await first).toBe(ASK_SAID)
  void host.ask("B")
  host.show()
  expect(await send({ ask: "A" }).reply).toMatchObject({ ok: true, result: { delivered: true } })
  expect(host.read).toEqual(["the blue one"])
})

it("an answer sent to wait in line is refused once its question closed, instead of waiting as something else", async () => {
  bot()
  const { reply, client } = send({ ask: "A", queue: true })
  expect(await reply).toMatchObject({ ok: false, error: { code: "QUESTION_CHANGED" } })
  expect(client.requests.map((r) => r.name)).not.toContain("queue.add")
})

it("a session that goes away before it confirms is reported as unknown, not as sent or unsent", async () => {
  const host = bot()
  const { reply } = send({ ask: "none" })
  await host.arrived()
  rmSync(headlessLivePath("t1", "tab-1"))
  expect(await reply).toMatchObject({ ok: false, error: { code: "UNCONFIRMED" } })
})

it("an answer for a question of a session that is gone is refused, not typed into the new one", async () => {
  bot()
  writeFileSync(headlessLivePath("t1", "tab-1"), "{}")
  const { reply, pasted } = send({ ask: "A" })
  expect(await reply).toMatchObject({ ok: false, error: { code: "QUESTION_CHANGED" } })
  expect(pasted).toEqual([])
})

it("a bot says it has a waiting message only once it is saved, and still sends it after a restart", async () => {
  const before = bot()
  before.work(true)
  const sent = handOver("t1", "tab-1", { op: "follow-up", id: "f1", text: "and the footer" })
  await before.arrived()
  await before.take()
  expect(await sent).toBe("taken")
  expect(before.read).toEqual([])

  const after = bot()
  after.drain()
  after.drain()
  expect(after.read).toEqual(["and the footer"])
  const third = bot()
  third.drain()
  expect(third.read).toEqual([])
})

it("a message that arrives while the session is being restarted goes to the new process, not the closing one", async () => {
  const host = bot()
  reopening = Date.now()
  const { reply, client } = send({})
  await vi.waitFor(() => expect(client.requests.filter((r) => r.name === "tabs.get").length).toBeGreaterThan(2))
  expect(existsSync(headlessControlPath("t1", "tab-1"))).toBe(false)
  reopening = undefined
  await host.take()
  expect(await reply).toMatchObject({ ok: true, result: { delivered: true } })
  expect(host.read).toEqual(["the blue one"])
})

it("only another session's message is marked as one that may wait for the owner's answer", async () => {
  const host = bot()
  const marks = async (params: Record<string, string | boolean>) => {
    const { reply } = send(params, `k${host.read.length + 1}`)
    const lines = await host.arrived()
    await host.take()
    expect(await reply).toMatchObject({ ok: true })
    return (JSON.parse(lines.at(-1) ?? "{}") as { peer?: true }).peer === true
  }
  expect(await marks({})).toBe(false)
  resetVerifiedSelfSession()
  await verifiedSelfSession(
    { ROVE_TASK_ID: "sender-1", ROVE_TAB_ID: "tab-1" },
    {
      pid: 500,
      sessions: async () => [{ key: "sender-1::tab-1", pid: 100, alive: true }],
      ps: async () => "  100     1 /bin/zsh -il\n  500   100 bun rove api send",
    },
  )
  expect(await marks({})).toBe(true)
  expect(await marks({ plain: true })).toBe(false)
})
