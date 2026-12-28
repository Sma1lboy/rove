import { expect, test } from "bun:test"
import type { TranscriptOrigin } from "@sma1lboy/rove-core/engine/history/task-transcript.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { taskRows } from "../src/feeds/task-rows.ts"
import { chatDeps, chatOps } from "../src/ops/bots/chat.ts"
import { type TerminalOpDeps, terminalOps } from "../src/ops/session/terminal.ts"
import { TASK_OPS } from "../src/ops/tasks/tasks.ts"
import { T, fakeApi, isolateTaskOpDeps } from "./task-ops-harness.ts"

isolateTaskOpDeps()

const at = new Date(0).toISOString()
const full = {
  id: T,
  title: "t",
  repo: "/r",
  branch: "b",
  worktreePath: "/w",
  kind: "task",
  status: "in_progress",
  pinned: false,
  vendor: "codex",
  prompt: "Fix the redirect.\n",
  createdAt: at,
  updatedAt: at,
} as SerializedTask
const { prompt: _prompt, ...rest } = full
const lean: SerializedTask = { ...rest, hasPrompt: true }

function api(cached: SerializedTask) {
  const fake = fakeApi({ "task.get": { task: full } })
  return { ...fake, api: { ...fake.api, localTask: () => cached } }
}
const reads = (calls: readonly object[]) => calls.filter((c) => "rpc" in c && c.rpc === "task.get").length

test("a row offers Run again whether the list carried the prompt or only said there is one", () => {
  const offered = (task: SerializedTask) => taskRows([task], null, [], Date.now())[0]?.hasPrompt
  expect([full, lean, rest as SerializedTask].map(offered)).toEqual([true, true, undefined])
})

test("task.get returns the prompt from the daemon when the cached row only says there is one", async () => {
  for (const [cached, asked] of [
    [lean, 1],
    [full, 0],
  ] as const) {
    const { api: bridge, calls } = api(cached)
    const reply = (await TASK_OPS["task.get"]?.run({ taskId: T }, { api: bridge })) as { task: SerializedTask }
    expect(reply.task.prompt).toBe(full.prompt)
    expect(reads(calls)).toBe(asked)
  }
})

test("continuing a chat and reading its model can still find the session by its first message", async () => {
  const origins: (TranscriptOrigin | undefined)[] = []
  const { api: bridge, calls } = api(lean)
  const deps = {
    readTab: () => undefined,
    planHandoff: async (...args: Parameters<TerminalOpDeps["planHandoff"]>) => {
      origins.push(args[5])
      return { kind: "handoff", prompt: "brief" }
    },
  } as unknown as TerminalOpDeps
  await terminalOps(deps)["tab.handoff"]?.run({ taskId: T, tabId: "tab-1" }, { api: bridge })

  const saved = chatDeps.historyModel
  chatDeps.historyModel = async (_engine, _dir, _pinned, origin) => {
    origins.push(origin)
    return null
  }
  try {
    await chatOps["session.model"]?.run({ taskId: T, tabId: "tab-1" }, { api: bridge })
  } finally {
    chatDeps.historyModel = saved
  }
  expect(reads(calls)).toBe(0)
  expect(await Promise.all(origins.map((o) => o?.loadPrompt?.()))).toEqual([full.prompt, full.prompt])
})

test("a session that never got an answer hands over the message it was started with", async () => {
  const handoff = (plan: object, tail?: string[]) => {
    const fake = fakeApi({ "task.get": { task: full }, "read-output": { terminal: { tail: tail ?? [] } } })
    const deps = { readTab: () => undefined, planHandoff: async () => plan } as unknown as TerminalOpDeps
    const bridge = { ...fake.api, localTask: () => lean }
    return terminalOps(deps)["tab.handoff"]?.run({ taskId: T, tabId: "tab-1" }, { api: bridge })
  }
  const first = { kind: "first-message", prompt: full.prompt }
  expect(await handoff({ kind: "no-transcript", engine: "Codex", unmatched: true })).toEqual(first)
  expect(await handoff({ kind: "no-transcript", engine: "Codex" })).toEqual(first)
  const signedOut = [
    "Error: Not logged in. Run `codex login`",
    "",
    "  ⚠ Engine exited (code 1). The lines above say why",
    "% ",
  ]
  expect(await handoff({ kind: "no-session" }, signedOut)).toEqual(first)
  expect(await handoff({ kind: "no-session" }, ["tests passed"])).toMatchObject({ kind: "handoff" })
})
