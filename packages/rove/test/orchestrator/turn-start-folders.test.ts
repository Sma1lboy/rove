import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { WorkspaceCheckpoints } from "@sma1lboy/rove-core/orchestrator/checkpoints.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { CheckpointQueue } from "@sma1lboy/rove-daemon/daemon/checkpoints/checkpoint-queue.ts"
import { snapshotTurn } from "@sma1lboy/rove-daemon/daemon/checkpoints/turn-snapshots.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const looked = vi.hoisted(() => ({ up: 0 }))
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>()
  const realpathSync = Object.assign((at: string) => {
    looked.up++
    return actual.realpathSync(at)
  }, actual.realpathSync)
  return { ...actual, realpathSync, default: { ...actual, realpathSync } }
})

let root: string
let tasks: Task[]
let checkpoints: WorkspaceCheckpoints
const taken: string[] = []
const touched: string[] = []

const session = (id: string, worktreePath: string) =>
  ({ id, repo: root, kind: "task", worktreePath }) as unknown as Task

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "rove-turn-folders-"))
  taken.length = 0
  touched.length = 0
  const byId = (id: unknown) => tasks.find((task) => task.id === id) as Task
  const worktrees = {
    pathExists: async () => true,
    takeCheckpoint: async (_dir: string, ownerId: string) => void taken.push(ownerId),
    planRewind: async (_dir: string, ownerId: string) => void touched.push(`plan ${ownerId}`),
    rewindToCheckpoint: async (_dir: string, ownerId: string) => void touched.push(`rewind ${ownerId}`),
  }
  const store = { get: byId, list: () => tasks }
  checkpoints = new WorkspaceCheckpoints(store, worktrees as never, { get: () => ({}) } as never, byId)
})

afterEach(() => {
  vi.useRealTimers()
  fs.rmSync(root, { recursive: true, force: true })
})

const startTurns = async (ids: readonly string[]) => {
  const queue = new CheckpointQueue()
  for (const taskId of ids)
    snapshotTurn(checkpoints, queue, { kind: "start", taskId, tabId: "tab-1", at: 1, running: [] })
  await queue.drain()
}

it("20 sessions starting a turn together do not look every session's folder up again for each one", async () => {
  tasks = Array.from({ length: 300 }, (_, i) => {
    const dir = path.join(root, `w${i}`)
    fs.mkdirSync(dir)
    return session(`t${i}`, dir)
  })
  looked.up = 0
  await startTurns(tasks.slice(0, 20).map((task) => String(task.id)))
  expect(taken).toHaveLength(20)
  expect(looked.up).toBeLessThan(300 * 3)
})

describe("a turn's snapshot reuses folder lookups, and", () => {
  const at = (name: string) => path.join(root, name)
  const nextTo = (id: string) => checkpoints.checkpointScope(id, { recent: true })

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
    for (const name of ["one", "two"]) fs.mkdirSync(at(name))
    fs.symlinkSync(at("one"), at("link"))
  })

  it("still matches a session added, moved or removed in between to the right folder", () => {
    tasks = [session("a", at("one")), session("b", at("two"))]
    expect(nextTo("a").sharerIds).toEqual(["a"])
    tasks = [...tasks, session("c", at("link"))]
    expect(nextTo("a").sharerIds).toEqual(["a", "c"])
    tasks = tasks.map((task) => (task.id === "b" ? session("b", at("one")) : task))
    expect(nextTo("a").sharerIds).toEqual(["a", "b", "c"])
    tasks = tasks.filter((task) => task.id !== "a")
    expect(nextTo("c").ownerId).toBe("b")
  })

  it("finds a folder that was not there the moment before", () => {
    tasks = [session("a", path.join(at("one"), "new")), session("b", path.join(at("link"), "new"))]
    expect(nextTo("b").ownerId).toBe("b")
    fs.mkdirSync(path.join(at("one"), "new"))
    expect(nextTo("b").ownerId).toBe("a")
  })

  it("never decides whose files are put back: that looks at the folders as they are now", async () => {
    tasks = [session("a", at("one")), session("b", at("two")), session("c", at("link"))]
    expect(nextTo("c").ownerId).toBe("a")
    fs.unlinkSync(at("link"))
    fs.symlinkSync(at("two"), at("link"))
    expect(checkpoints.checkpointScope("c")).toEqual({ ownerId: "b", sharerIds: ["b", "c"] })
    await checkpoints.planRewind("c", { to: 1 })
    await checkpoints.rewindToCheckpoint("c", 1)
    expect(touched).toEqual(["plan b", "rewind b"])

    vi.advanceTimersByTime(1_000)
    expect(nextTo("c").ownerId).toBe("b")
  })
})
