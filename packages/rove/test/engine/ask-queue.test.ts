import {
  createHeadlessHostBridge,
  createHostIO,
  createLiveState,
} from "@sma1lboy/rove-core/engine/headless/host-runtime.ts"
import type { HostTurnState } from "@sma1lboy/rove-core/engine/headless/host-runtime.ts"
import { ASK_REPLIED } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { afterEach, expect, it, vi } from "vitest"

afterEach(() => vi.restoreAllMocks())

function chat(engine = "claude") {
  vi.spyOn(process.stdout, "write").mockReturnValue(true)
  const live = createLiveState(engine, [], null)
  const reports: string[] = []
  const turn = { sessionId: "", stops: 0, answer: null, accept: () => {}, submit: () => {} } as unknown as HostTurnState
  const { host } = createHeadlessHostBridge({
    engine,
    cwd: "/",
    io: createHostIO("Claude"),
    live,
    reporter: { raiseGate: async () => true } as never,
    turn,
    report: (kind) => void reports.push(kind),
  })
  const ask = (id: string, signal?: AbortSignal) =>
    host.ask({ id, title: `${id}?`, body: [], options: [{ key: "allow", label: "Allow" }] }, signal)
  return { host, live, reports, turn, ask, shown: () => live.get().ask?.id }
}

it("shows two questions one after the other and answers each", async () => {
  const c = chat()
  c.host.turnStart()
  const [a, b] = [c.ask("a"), c.ask("b")]
  expect(c.shown()).toBe("a")
  c.turn.answer?.("allow")
  expect(await a).toBe("allow")
  expect(c.shown()).toBe("b")
  expect(c.reports.at(-1)).toBe("awaiting-input")
  c.turn.answer?.("deny")
  expect(await b).toBe("deny")
  expect(c.shown()).toBeUndefined()
  expect(c.reports.at(-1)).toBe("turn-start")
})

it("keeps a background agent's question open when the main turn ends, then says the turn is over", async () => {
  const c = chat()
  c.host.turnStart()
  const answer = c.ask("a")
  c.host.turnEnd()
  expect(c.shown()).toBe("a")
  expect(c.reports.at(-1)).toBe("awaiting-input")
  c.turn.answer?.("allow")
  expect(await answer).toBe("allow")
  expect(c.reports.slice(-2)).toEqual(["turn-start", "turn-complete"])
})

it("drops the question of an agent that was stopped", async () => {
  const c = chat()
  c.host.turnStart()
  const stop = new AbortController()
  const answer = c.ask("a", stop.signal)
  stop.abort()
  expect(await answer).toBe("deny")
  expect(c.shown()).toBeUndefined()
  expect(c.reports.at(-1)).toBe("turn-start")
})

it.each([
  ["claude", "deny", "boom"],
  ["codex", ASK_REPLIED, undefined],
])("leaves no question behind a failed %s turn", async (engine, key, error) => {
  const c = chat(engine)
  c.host.turnStart()
  const both = Promise.all([c.ask("a"), c.ask("b")])
  c.host.turnEnd(error)
  expect(await both).toEqual([key, key])
  expect(c.shown()).toBeUndefined()
})
