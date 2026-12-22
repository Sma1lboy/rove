import { readClaudeStream } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/headless-runtime.ts"
import { createCodexNotifier } from "@sma1lboy/rove-core/engine/adapters/codex-local/headless.ts"
import {
  type HeadlessHostContext,
  type LiveStateStore,
  createHeadlessHostBridge,
} from "@sma1lboy/rove-core/engine/headless/host-runtime.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

beforeEach(() => void vi.useFakeTimers({ now: 1_000_000 }))
afterEach(() => void vi.useRealTimers())

function rig(engine: string) {
  let state = { working: false, text: "", settled: "", tool: null } as unknown as ReturnType<LiveStateStore["get"]>
  const noop = () => {}
  const turn = { accept: noop } as unknown as HeadlessHostContext["turn"]
  const { host } = createHeadlessHostBridge({
    engine,
    cwd: "/",
    io: {
      out: noop,
      say: noop,
      fresh: noop,
      note: noop,
      title: noop,
      markMidLine: noop,
      prose: { push: noop, end: noop },
    },
    live: {
      get: () => state,
      set: (patch: object) => {
        state = { ...state, ...patch }
      },
      writeNow: noop,
      clearTimer: noop,
    },
    reporter: {},
    turn,
    report: noop,
  } as unknown as HeadlessHostContext)
  return { host, turn, now: () => state.progress }
}

it("Codex: says thinking only while it reasons, counts its plan, and keeps the time it last said anything", () => {
  const { host, now } = rig("codex")
  const notify = createCodexNotifier(host)
  notify("turn/started", { turn: { id: "t" } })
  expect(now()).toEqual({ startedAt: 1_000_000, movedAt: 1_000_000, phase: "preparing" })
  notify("item/started", { item: { type: "reasoning", id: "r" } })
  expect(now()?.phase).toBe("thinking")
  vi.advanceTimersByTime(20_000)
  notify("item/completed", { item: { type: "reasoning", id: "r" } })
  expect(now()).toMatchObject({ phase: "preparing", movedAt: 1_020_000 })
  vi.advanceTimersByTime(60_000)
  expect(now()?.movedAt).toBe(1_020_000)
  notify("turn/plan/updated", { plan: [{ status: "completed" }, { status: "inProgress" }, { status: "pending" }] })
  expect(now()?.plan).toEqual({ done: 1, total: 3 })
  notify("item/started", { item: { type: "commandExecution", id: "c", command: "ls" } })
  expect(now()?.phase).toBe("tool")
  vi.advanceTimersByTime(30_000)
  notify("thread/tokenUsage/updated", { turnId: "t" })
  expect(now()?.movedAt).toBe(1_110_000)
  notify("item/completed", { item: { type: "commandExecution", id: "c" } })
  expect(now()?.phase).toBe("preparing")
  notify("item/agentMessage/delta", { delta: "Done" })
  expect(now()).toMatchObject({ phase: "writing", startedAt: 1_000_000, plan: { done: 1, total: 3 } })
  notify("turn/completed", { turn: { id: "t", status: "completed" } })
  expect(now()).toBeNull()
})

it("time spent waiting for the owner's answer is not counted as silence", async () => {
  const { host, turn, now } = rig("claude")
  host.turnStart()
  const answered = host.ask({ id: "a", title: "Run it?", body: [], options: [] })
  vi.advanceTimersByTime(300_000)
  turn.answer?.("allow")
  await answered
  expect(now()?.movedAt).toBe(1_300_000)
})

it("Claude: tells thinking, writing a command and writing the reply apart, and a busy subagent counts as movement", async () => {
  const { host, now } = rig("claude")
  const seen: unknown[] = []
  const event = (event: object) => ({ type: "stream_event", event })
  const messages = [
    event({ type: "content_block_start", content_block: { type: "thinking" } }),
    event({ type: "content_block_start", content_block: { type: "tool_use", name: "Bash", id: "b" } }),
    { type: "assistant", message: { content: [{ type: "tool_use", name: "Bash", input: { command: "ls" } }] } },
    { type: "assistant", parent_tool_use_id: "b", message: { content: [] } },
    { type: "user", message: { content: [{ type: "tool_result" }] } },
    event({ type: "content_block_delta", delta: { type: "text_delta", text: "Done" } }),
  ]
  async function* session() {
    for (const message of messages) {
      vi.advanceTimersByTime(5000)
      yield message
      seen.push([now()?.phase, now()?.movedAt])
    }
  }
  host.turnStart()
  await readClaudeStream({
    session: session() as never,
    host,
    modelState: { currentModel: null, knownModels: [], unrecognizedModel: null },
    handleSystem: () => undefined,
    watchLatestCommandOutput: () => {},
    unwatch: () => {},
  })
  expect(seen).toEqual([
    ["thinking", 1_005_000],
    ["preparing", 1_010_000],
    ["tool", 1_015_000],
    ["tool", 1_020_000],
    ["preparing", 1_025_000],
    ["writing", 1_030_000],
  ])
})
