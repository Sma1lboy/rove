import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { Orchestrator, PLACEHOLDER_TASK_TITLE } from "@sma1lboy/rove-core/orchestrator/core.ts"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import { GitWorktreeManager } from "@sma1lboy/rove-core/orchestrator/worktree/manager.ts"
import {
  pinnedConversation,
  runAutoTitlePass as runPassWithVendor,
} from "@sma1lboy/rove-daemon/daemon/quota/auto-title-poller.ts"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

let tmpRoot: string
let store: TaskIndexStore
let orch: Orchestrator

beforeEach(async () => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rove-autotitle-"))
  store = new TaskIndexStore({ homeDir: path.join(tmpRoot, "home") })
  await store.load()
  orch = new Orchestrator({ store, worktrees: new GitWorktreeManager() })
})

afterEach(() => {
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  } catch {}
})

async function makeTask(opts: { title?: string; worktree?: string; groupId?: string }) {
  const task = await orch.createTask({ repo: "/repo", title: opts.title, groupId: opts.groupId })
  if (opts.worktree !== undefined) await store.update(task.id, { worktreePath: opts.worktree })
  return task.id
}

const runAutoTitlePass = (
  ...args: [Parameters<typeof runPassWithVendor>[0], Parameters<typeof runPassWithVendor>[1]]
): ReturnType<typeof runPassWithVendor> => runPassWithVendor(args[0], args[1], "(new task)", "claude")

describe("runAutoTitlePass", () => {
  test("renames only placeholder tasks that have a worktree", async () => {
    const placeholderWithWorktree = await makeTask({ worktree: "/wt/a" })
    const alreadyNamed = await makeTask({ title: "Fix login 500", worktree: "/wt/b" })
    const placeholderNoWorktree = await makeTask({ worktree: undefined })

    const renamed = await runAutoTitlePass(orch, async (worktree) => `title-for-${worktree}`)

    expect(renamed.map((r) => r.id)).toEqual([placeholderWithWorktree])
    expect(renamed[0]?.title).toBe("title-for-/wt/a")
    expect(orch.getTask(placeholderWithWorktree)?.title).toBe("title-for-/wt/a")
    expect(orch.getTask(alreadyNamed)?.title).toBe("Fix login 500")
    expect(orch.getTask(placeholderNoWorktree)?.title).toBe(PLACEHOLDER_TASK_TITLE)
  })

  test("a failing task does not block the others", async () => {
    const boom = await makeTask({ worktree: "/wt/boom" })
    const ok = await makeTask({ worktree: "/wt/ok" })

    const renamed = await runAutoTitlePass(orch, async (worktree) => {
      if (worktree === "/wt/boom") throw new Error("disk read failed")
      return `title-for-${worktree}`
    })

    expect(renamed.map((r) => r.id)).toEqual([ok])
    expect(orch.getTask(boom)?.title).toBe(PLACEHOLDER_TASK_TITLE)
    expect(orch.getTask(ok)?.title).toBe("title-for-/wt/ok")
  })

  test("does not overwrite a manual rename that lands during the disk read", async () => {
    const id = await makeTask({ worktree: "/wt/a" })

    const renamed = await runAutoTitlePass(orch, async () => {
      await orch.setTitle(id, "User chose this")
      return "derived-title"
    })

    expect(renamed).toEqual([])
    expect(orch.getTask(id)?.title).toBe("User chose this")
  })

  test("appends #i/N to fan-out siblings whose derived titles would collide", async () => {
    const a = await makeTask({ worktree: "/wt/a", groupId: "g1" })
    const b = await makeTask({ worktree: "/wt/b", groupId: "g1" })
    const solo = await makeTask({ worktree: "/wt/solo" })

    await runAutoTitlePass(orch, async () => "same prompt title")

    expect(orch.getTask(a)?.title).toBe("same prompt title #1/2")
    expect(orch.getTask(b)?.title).toBe("same prompt title #2/2")
    expect(orch.getTask(solo)?.title).toBe("same prompt title")
  })
})

describe("runAutoTitlePass on a shared directory", () => {
  const byId = async (_vendor: string, sessionId: string) => `own-${sessionId}`

  test("a second conversation in a shared directory never takes its sibling's title from the directory scan", async () => {
    const first = await makeTask({ title: "first conversation", worktree: "/repo" })
    const second = await makeTask({ worktree: "/repo" })

    const renamed = await runPassWithVendor(orch, async () => "first conversation", "(new task)", "claude", {
      conversationOf: () => undefined,
      deriveById: byId,
    })

    expect(renamed).toEqual([])
    expect(orch.getTask(second)?.title).toBe(PLACEHOLDER_TASK_TITLE)
    expect(orch.getTask(first)?.title).toBe("first conversation")
  })

  test("it is named from its own pinned session instead", async () => {
    await makeTask({ title: "first conversation", worktree: "/repo" })
    const second = await makeTask({ worktree: "/repo" })
    const scans: string[] = []

    await runPassWithVendor(
      orch,
      async (worktree) => {
        scans.push(worktree)
        return "first conversation"
      },
      "(new task)",
      "claude",
      { conversationOf: (id) => (id === second ? { sessionId: "s-2", vendor: "omp" } : undefined), deriveById: byId },
    )

    expect(orch.getTask(second)?.title).toBe("own-s-2")
    expect(scans).toEqual([])
  })

  test("a task alone in its directory still uses the directory scan", async () => {
    const solo = await makeTask({ worktree: "/wt/solo" })
    await runPassWithVendor(orch, async () => "scanned", "(new task)", "claude", {
      conversationOf: () => ({ sessionId: "unused" }),
      deriveById: byId,
    })
    expect(orch.getTask(solo)?.title).toBe("scanned")
  })
})

describe("runAutoTitlePass on a No folder conversation", () => {
  test("is named from its own session, never the directory scan, and stays Ungrouped", async () => {
    const dir = fs.mkdtempSync(path.join(tmpRoot, "scratch-"))
    const scratch = await orch.openDirectoryTask({ dir, noProject: true })
    const scans: string[] = []
    const deriveScan = async (worktree: string) => {
      scans.push(worktree)
      return "someone else's conversation"
    }

    await runPassWithVendor(orch, deriveScan, "(new task)", "claude", {
      conversationOf: () => undefined,
      deriveById: async () => "unused",
    })
    expect(orch.getTask(scratch.id)?.title).toBe("")

    await runPassWithVendor(orch, deriveScan, "(new task)", "claude", {
      conversationOf: () => ({ sessionId: "s-1" }),
      deriveById: async (_vendor, sessionId) => `own-${sessionId}`,
    })
    expect(orch.getTask(scratch.id)).toMatchObject({ title: "own-s-1", noProject: true })
    expect(scans).toEqual([])
  })
})

describe("pinnedConversation", () => {
  test("reads the first engine tab's pinned session and vendor; anything else is none", () => {
    expect(
      pinnedConversation({
        tabs: [
          { kind: "command", id: "tab-1", sessionId: "not-an-engine" },
          { kind: "engine", id: "tab-2", sessionId: "abc", vendor: "omp" },
        ],
      }),
    ).toEqual({ sessionId: "abc", vendor: "omp" })
    expect(pinnedConversation({ tabs: [{ kind: "engine", id: "tab-1", sessionId: null }] })).toBeUndefined()
    expect(pinnedConversation(null)).toBeUndefined()
  })
})

describe("runAutoTitlePass retry", () => {
  test("a task with nothing to title from is retried only after its transcripts change", async () => {
    const id = await makeTask({ worktree: "/wt/quiet" })
    let mtime = 1000
    let derives = 0
    let title = ""
    const retry = { stamp: async () => mtime, failed: new Map<string, number>() }
    const derive = async () => {
      derives++
      return title
    }
    const pass = () => runPassWithVendor(orch, derive, "(new task)", "claude", undefined, retry)
    await pass()
    await pass()
    expect(derives).toBe(1)
    mtime = 2000
    title = "Now it has a prompt"
    expect((await pass()).map((r) => r.id)).toEqual([id])
    expect(derives).toBe(2)
  })
})
