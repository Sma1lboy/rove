import { expect, test } from "bun:test"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../src/i18n/index.ts"
import type { AppModel } from "../src/model.ts"
import { archiveBatch, archivePlan, archiveRisk } from "../src/rail/archive-batch.ts"

function fixture(rows: Partial<TaskRow>[]) {
  const writes: unknown[] = []
  const model = {
    remote: { get: () => [] },
    tasks: { get: () => ({ tasks: rows }) },
    tabs: { get: () => ({}) },
    client: {
      request: async (_op: string, { taskId }: { taskId: string }) => ({ tabs: [{ alive: taskId === "shell" }] }),
    },
    act: async (op: string, args: { taskId: string }) => {
      writes.push([op, args])
      if (args.taskId === "race") throw new Error("TASK_BUSY")
    },
  } as unknown as AppModel
  return { model, writes }
}

test("bulk archive leaves live sessions alone and continues after a busy refusal without forcing it", async () => {
  const { model, writes } = fixture([
    { id: "working", activity: { state: "running", forMs: 10 } },
    { id: "shell" },
    { id: "race" },
    { id: "safe" },
  ])
  const result = await archiveBatch(model, new Set(["working", "shell", "race", "safe"]))
  expect(result.count).toBe(1)
  expect(result.failed).toHaveLength(2)
  expect(writes).toEqual(["race", "safe"].map((taskId) => ["task.archive", { taskId, archived: true }]))
})

test("a parent cannot silently take unselected or live descendants with it", async () => {
  const { model, writes } = fixture([{ id: "a" }, { id: "b", parentTaskId: "a" }, { id: "c", parentTaskId: "b" }])
  expect(archivePlan(model, new Set(["a", "b"])).chosen).toEqual([])
  expect((await archiveBatch(model, new Set(["a", "b", "c"]))).count).toBe(3)
  expect(writes).toEqual([["task.archive", { taskId: "a", archived: true }]])
  const { model: busy } = fixture([
    { id: "a" },
    { id: "b", parentTaskId: "a", activity: { state: "permission_needed", forMs: 1 } },
  ])
  expect(archivePlan(busy, new Set(["a", "b"])).chosen).toEqual([])
})

test("merged sessions with unreadable or dirty checkouts do not look clean", () => {
  const risk = (changes?: TaskRow["changes"]) => archiveRisk({ changes, pr: { lifecycle: "merged" } } as TaskRow)
  expect(risk({ added: 0, deleted: 0 })).toBeNull()
  expect(risk({ added: 0, deleted: 1 })).toBe(t("menu.archiveDirty"))
  expect(risk({ unreadable: true })).toBe(t("menu.archiveUnknown"))
  expect(risk()).toBe(t("menu.archiveUnknown"))
})
