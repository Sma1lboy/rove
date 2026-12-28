import { afterEach, beforeEach, expect } from "bun:test"
import { readTabsSnapshot } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { type SharedTabs, type TabOp, applyTabOps } from "@sma1lboy/rove-daemon/daemon/stores/tabs-ops.ts"
import { taskOpDeps } from "../src/ops/tasks/tasks-shared.ts"
import { TASK_OPS } from "../src/ops/tasks/tasks.ts"
import type { BridgeApi } from "../src/ops/types.ts"

export type Call = { verb: string; argv: readonly string[]; machine?: string } | { rpc: string; payload: unknown }

export function fakeApi(replies: Record<string, unknown> = {}): {
  api: BridgeApi
  calls: Call[]
  tabs: (taskId: string) => SharedTabs | null
} {
  const calls: Call[] = []
  const held = new Map<string, SharedTabs | null>()
  const tabs = (taskId: string) => {
    if (!held.has(taskId)) held.set(taskId, (readTabsSnapshot(taskId) ?? null) as SharedTabs | null)
    return held.get(taskId) ?? null
  }
  const daemonTabs = (payload: unknown) => {
    const { taskId, ops } = payload as { taskId: string; ops: TabOp[] }
    const { state } = applyTabOps(tabs(taskId), ops)
    held.set(taskId, state)
    return { state }
  }
  const reply = (name: string, payload?: unknown): unknown => {
    if (name === "tabs.apply" && !(name in replies)) return daemonTabs(payload)
    const r = replies[name]
    return typeof r === "function" ? (r as () => unknown)() : r
  }
  const api: BridgeApi = {
    async verb(name, argv, machine) {
      calls.push(machine === undefined ? { verb: name, argv } : { verb: name, argv, machine })
      return reply(name) as never
    },
    async rpc(name, payload) {
      calls.push({ rpc: name, payload })
      return reply(name, payload) as never
    },
  }
  return { api, calls, tabs }
}

export const NEVER_LISTS_MODELS = {
  "engine-list": () => {
    throw new Error("a task op listed every engine's models")
  },
}
export const REPO = "/work/payments-api"
export const TASKS = { tasks: [{ repo: REPO }] }
export const T = "01M4756MVZKGC84R07M659BEJW"

export async function run(op: string, args: Record<string, unknown>, replies: Record<string, unknown> = {}) {
  const { api, calls } = fakeApi({ ...NEVER_LISTS_MODELS, "task.list": TASKS, ...replies })
  const spec = TASK_OPS[op]
  if (!spec) throw new Error(`no op ${op}`)
  const result = await spec.run(args, { api })
  return { result, calls }
}

export async function refused(op: string, args: Record<string, unknown>, replies: Record<string, unknown> = {}) {
  const { api, calls } = fakeApi({ ...NEVER_LISTS_MODELS, "task.list": TASKS, ...replies })
  await expect(TASK_OPS[op]?.run(args, { api })).rejects.toMatchObject({ name: "BridgeError" })
  expect(
    calls.filter(
      (c) =>
        "verb" in c ||
        ("rpc" in c &&
          c.rpc !== "task.list" &&
          c.rpc !== "worktree.discoverAdoptable" &&
          c.rpc !== "worktree.legacyAdopted"),
    ),
  ).toEqual([])
}

export function isolateTaskOpDeps(): void {
  const saved = { ...taskOpDeps }
  beforeEach(() => {
    taskOpDeps.savedRepos = () => []
    taskOpDeps.rememberEngine = () => {}
    taskOpDeps.preferredEngine = () => "claude"
  })
  afterEach(() => {
    Object.assign(taskOpDeps, saved)
  })
}
