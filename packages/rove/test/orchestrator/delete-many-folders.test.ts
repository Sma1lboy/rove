import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, unlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import type { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const lookups = vi.hoisted(() => ({ n: 0 }))
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>()
  const counted = Object.assign((path: string) => {
    lookups.n++
    return actual.realpathSync(path)
  }, actual.realpathSync)
  return { ...actual, realpathSync: counted, default: { ...actual, realpathSync: counted } }
})

let home: string
let store: TaskIndexStore
let orch: Orchestrator
beforeEach(async () => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "rove-delete-many-")))
  store = new TaskIndexStore({ homeDir: home })
  await store.load()
  const worktrees = {
    pendingWork: async () => ({ dirty: [], ignored: [] }),
    remove: async () => {},
    deleteTaskCheckpoints: async () => 0,
    moveTaskCheckpoints: async () => 0,
  }
  orch = new Orchestrator({ store, worktrees: worktrees as unknown as GitWorktreeManager })
})
afterEach(() => {
  orch.dispose()
  rmSync(home, { recursive: true, force: true })
})

async function session(folder: string) {
  mkdirSync(join(home, folder), { recursive: true })
  const { id } = await orch.createTask({ repo: "/repo", title: folder, vendor: "claude" })
  await store.update(id, { worktreePath: join(home, folder) })
  return id
}

it("deleting 20 sessions at once looks each session's folder up a few times, not 20", async () => {
  const ids = await Promise.all(Array.from({ length: 120 }, (_, i) => session(`w${i}`)))
  lookups.n = 0
  await Promise.all(ids.slice(0, 20).map((id) => orch.prepareTaskDeletion(id, { force: true })))
  expect(lookups.n).toBeLessThan(120 * 4)
})

it("a folder that points elsewhere by the next deletion is looked up again", async () => {
  const [first, second] = [await session("a"), await session("b")]
  const heir = await session("c")
  const link = join(home, "link")
  symlinkSync(join(home, "a"), link)
  await store.update(heir, { worktreePath: link })
  await orch.prepareTaskDeletion(first, { force: true })
  expect(store.get(heir)?.keepsCheckpoints).toBe(true)
  await store.update(heir, { keepsCheckpoints: undefined })
  unlinkSync(link)
  symlinkSync(join(home, "b"), link)
  await orch.prepareTaskDeletion(second, { force: true })
  expect(store.get(heir)?.keepsCheckpoints).toBe(true)
})
