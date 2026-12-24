import type { DaemonTask } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type { NoticeEventPayload } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { createRemountCheck } from "@sma1lboy/rove-daemon/daemon/worktree/remount-watch.ts"
import type { WorkspaceRemount } from "@sma1lboy/rove-daemon/workspace.ts"
import { describe, expect, it } from "vitest"

function task(id: string, extra: Partial<DaemonTask> = {}): DaemonTask {
  return {
    id,
    title: id,
    repo: "/repo",
    branch: id,
    worktreePath: `/w/${id}`,
    kind: "task",
    status: "backlog",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...extra,
  }
}

function harness(
  tasks: readonly DaemonTask[],
  answer: (id: string) => WorkspaceRemount | null | Promise<WorkspaceRemount | null>,
) {
  const ui = { listening: true }
  const published: NoticeEventPayload[] = []
  const asked: string[] = []
  const check = createRemountCheck({
    listTasks: () => tasks,
    remount: async (id) => {
      asked.push(id)
      return answer(id)
    },
    publish: (n) => published.push(n),
    heard: () => ui.listening,
    now: () => 1,
    waitMs: 20,
  })
  return { check, published, asked, ui }
}

const layerfs = { workspace: { backend: "layerfs" } } as const

describe("remount watch", () => {
  it("tells the user which checkpoint a session came back to, and stays quiet while mounts are alive", async () => {
    const h = harness([task("a", layerfs), task("b", layerfs), task("c", layerfs)], (id) =>
      id === "a" ? { checkpoint: 3 } : id === "b" ? {} : null,
    )
    await h.check()
    expect(h.published.map((n) => [n.taskId, n.kind])).toEqual([
      ["a", "needs_input"],
      ["b", "needs_input"],
    ])
    expect(h.published[0]?.body).toMatch(/checkpoint 3/)
    expect(h.published[1]?.body).toMatch(/where it started/)
    for (const n of h.published) expect(n.body).toMatch(/restart the engine/i)
  })

  it("asks only for sessions with a folder of their own that are not being deleted", async () => {
    const h = harness(
      [
        task("own", layerfs),
        task("unmade", { ...layerfs, worktreePath: "" }),
        task("sharer", { ...layerfs, sharesWorkspaceOf: "own" }),
        task("leaving", {
          ...layerfs,
          deletion: { phase: "running", force: false, requestedAt: "2026-12-01T00:00:00.000Z" },
        }),
        task("plain"),
      ],
      () => null,
    )
    await h.check()
    expect(h.asked).toEqual(["own"])
  })

  it("reports a refused remount once, goes on to the next session, and reports again after a recovery", async () => {
    let refuse = true
    const h = harness([task("bad", layerfs), task("good", layerfs)], (id) => {
      if (id === "good") return null
      if (refuse) throw new Error("--path /w/bad is not empty")
      return null
    })
    await h.check()
    await h.check()
    expect(h.asked).toEqual(["bad", "good", "bad", "good"])
    expect(h.published).toHaveLength(1)
    expect(h.published[0]).toMatchObject({ taskId: "bad", body: expect.stringContaining("is not empty") })
    refuse = false
    await h.check()
    refuse = true
    await h.check()
    expect(h.published).toHaveLength(2)
  })

  it("keeps every notice until a UI is there to show it, while remounting at once", async () => {
    const lost = new Set(["a", "b"])
    const h = harness([task("a", layerfs), task("b", layerfs)], (id) => (lost.delete(id) ? { checkpoint: 1 } : null))
    h.ui.listening = false
    await h.check()
    expect(h.asked).toEqual(["a", "b"])
    expect(h.published).toEqual([])
    h.ui.listening = true
    await h.check()
    await h.check()
    expect(h.published.map((n) => n.taskId)).toEqual(["a", "b"])
  })

  it("goes on with the other sessions while one never answers, and reports that one when it does", async () => {
    const stuck = Promise.withResolvers<WorkspaceRemount>()
    const h = harness([task("stuck", layerfs), task("fine", layerfs)], (id) => (id === "stuck" ? stuck.promise : null))
    await h.check()
    await h.check()
    expect(h.asked).toEqual(["stuck", "fine", "fine"])
    stuck.resolve({ checkpoint: 2 })
    await h.check()
    expect(h.published.map((n) => n.taskId)).toEqual(["stuck"])
  })
})
