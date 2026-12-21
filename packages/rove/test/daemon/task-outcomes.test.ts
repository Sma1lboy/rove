import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { daemonRuntime } from "@/core/daemon-runtime"
import type { AgentTurnRecord, DaemonTask, TaskPRStatus } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { TaskOutcomesStore } from "@sma1lboy/rove-daemon/daemon/stores/task-outcomes.ts"
import { afterEach, describe, expect, it, vi } from "vitest"

let dir: string | null = null
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true })
  dir = null
})

const URL = "https://github.com/o/r/pull/7"
const pr = (lifecycle: TaskPRStatus["lifecycle"]): TaskPRStatus => ({
  provider: "github",
  lifecycle,
  checkState: "none",
  number: 7,
  url: URL,
  additions: 10,
  deletions: 3,
})
const task = (over: Partial<DaemonTask> = {}): DaemonTask => ({
  id: "t1",
  title: "Fix it",
  repo: "/repo",
  branch: "fix/it",
  worktreePath: "/wt",
  status: "backlog" as DaemonTask["status"],
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  ...over,
})
const turn = (id: string, model = "claude-opus-5-5"): AgentTurnRecord => ({
  id,
  taskId: "t1",
  vendor: "claude",
  model,
  startedAt: 1_000,
  endedAt: 2_000,
  usage: {
    input_tokens: 1_000_000,
    output_tokens: 0,
    cache_read_input_tokens: 1_000_000,
    cache_creation_input_tokens: 0,
  },
})

async function setup(viewed?: { state: string }) {
  dir = await mkdtemp(join(tmpdir(), "rove-outcomes-"))
  const path = join(dir, "task-outcomes.jsonl")
  const live = new Map<string, DaemonTask>()
  const turns: AgentTurnRecord[] = []
  const viewPr = vi.fn(async () =>
    viewed
      ? { kind: "pr" as const, view: { number: 7, url: URL, additions: 10, deletions: 3, ...viewed } }
      : { kind: "empty" as const },
  )
  const open = async () => {
    const store = new TaskOutcomesStore(path, {
      orch: { getTask: (id) => live.get(id) },
      turnsOf: () => turns,
      runtime: daemonRuntime,
      viewPr,
    })
    await store.init()
    return store
  }
  const rows = async () =>
    (await readFile(path, "utf8").catch(() => ""))
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line))
  return { path, live, turns, viewPr, open, rows }
}

describe("TaskOutcomesStore", () => {
  it("writes one merged row, adds the turn that merged it later, and keeps it merged through deletion", async () => {
    const { live, turns, open, rows } = await setup()
    const store = await open()
    live.set("t1", task({ prStatus: pr("open") }))
    await store.settle("t1")
    expect(await rows()).toEqual([])

    live.set("t1", task({ prStatus: pr("merged") }))
    await store.settle("t1", { justNow: true })
    await store.settle("t1")
    expect(await rows()).toMatchObject([
      { taskId: "t1", result: "merged", pr: URL, additions: 10, deletions: 3, usd: null },
    ])

    turns.push(turn("a"))
    expect(await store.list()).toMatchObject([{ tokens: { input: 1_000_000, cacheRead: 1_000_000 }, usd: 4.2 }])
    await store.settleDeleted(live.get("t1") as DaemonTask)
    turns.length = 0
    await store.settle("t1")
    expect(await rows()).toMatchObject([{ result: "merged", usd: 4.2, model: "claude-opus-5-5" }])
    expect(await (await open()).list()).toHaveLength(1)
  })

  it("records a deleted unmerged session as abandoned, with no usd once a turn has no price", async () => {
    const { turns, open, rows } = await setup()
    turns.push(turn("a"), turn("b", "some-model"))
    await (await open()).settleDeleted(task())
    expect(await rows()).toMatchObject([{ result: "abandoned", pr: null, usd: null, tokens: { input: 2_000_000 } }])
  })

  it("corrects abandoned to merged when the PR merged after the last poll, known or found by branch", async () => {
    for (const known of [pr("open"), undefined]) {
      const { open, rows, viewPr } = await setup({ state: "MERGED" })
      await (await open()).settleDeleted(task({ prStatus: known }))
      await vi.waitFor(async () => expect(await rows()).toMatchObject([{ result: "merged", pr: URL }]))
      expect(viewPr.mock.calls).toEqual([known ? [URL, undefined] : ["fix/it", "/repo"]])
    }
  })

  it("skips rows that could never merge: directory chats, shared worktrees, unused checkouts", async () => {
    const { open, rows } = await setup()
    const store = await open()
    await store.settleDeleted(task({ kind: "dir" }))
    await store.settleDeleted(task({ sharesWorkspaceOf: "owner", prStatus: pr("merged") }))
    await store.settleDeleted(task({ worktreeOnly: true }))
    expect(await rows()).toEqual([])
  })

  it("dates a PR that had settled before the ledger existed by the session's last change, not today", async () => {
    const { live, open, rows } = await setup()
    live.set("t1", task({ prStatus: pr("merged") }))
    await (await open()).settle("t1")
    expect(await rows()).toMatchObject([{ endedAt: "2026-12-01T00:00:00.000Z" }])
  })

  it("counts a local land as merged", async () => {
    const { live, open, rows } = await setup()
    live.set("t1", task())
    const store = await open()
    await store.settle("t1", { landed: true })
    await store.settleDeleted(task())
    expect(await rows()).toMatchObject([{ result: "merged", pr: null }])
  })

  it("survives a torn last line", async () => {
    const { path, open, rows } = await setup()
    await (await open()).settleDeleted(task())
    await writeFile(path, `${await readFile(path, "utf8")}{"taskId":"t2","resu`)
    await (await open()).settleDeleted(task({ id: "t3" }))
    expect((await rows()).map((row) => row.taskId)).toEqual(["t1", "t3"])
  })
})
