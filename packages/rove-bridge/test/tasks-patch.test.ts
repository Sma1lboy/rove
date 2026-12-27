import { expect, test } from "bun:test"
import { applyTasksPatch, archivedKeyOf, diffPayload, indexPayload, isStampPatch } from "../src/feeds/tasks-patch.ts"
import type { TaskRow, TasksPayload } from "../src/transport/protocol.ts"

const row = (id: string, more: Record<string, unknown> = {}) => ({ id, title: id, ...more }) as unknown as TaskRow
const list = (tasks: TaskRow[], archived: TaskRow[] = [], attention: unknown[] = []) =>
  ({ rev: 1, tasks, archived, attention, gates: [] }) as unknown as TasksPayload
const patchOf = (a: TasksPayload, b: TasksPayload) => diffPayload(indexPayload(a), indexPayload(b), b, a.rev ?? 0)

test("one changed row among many is the whole patch, and applying it gives the new list", () => {
  const rows = Array.from({ length: 1000 }, (_, i) => row(`t${i}`))
  const before = list(rows)
  const after = list(rows.map((r) => (r.id === "t500" ? row("t500", { title: "renamed" }) : r)))
  const patch = patchOf(before, after)
  expect(patch?.tasks).toEqual({ upsert: [row("t500", { title: "renamed" })], remove: [] })
  expect(applyTasksPatch(before, patch as never).tasks).toEqual(after.tasks)
})

test("adds, removes, moves, an archive and an inbox change all survive the round trip", () => {
  const before = list([row("a"), row("b"), row("c")], [row("z")])
  const after = list(
    [row("c"), row("a", { pinned: true }), row("d")],
    [row("z"), row("b", { archived: true })],
    [{ id: "n1" }],
  )
  const patch = patchOf(before, after)
  expect(patch?.tasks?.order).toEqual(["c", "a", "d"])
  const applied = applyTasksPatch(before, patch as never)
  expect(applied).toEqual({ ...after, rev: 2, archivedKey: archivedKeyOf(indexPayload(after)) })
})

test("a clock that only ticked is no change", () => {
  const at = (forMs: number) => list([row("a", { activity: { state: "running", since: 5, forMs } })])
  expect(patchOf(at(100), at(900))).toBeNull()
})

test("a renamed Webhooks channel reaches open pages as a patch, and an unchanged list sends none", () => {
  const ch = (name: string) => ({ ...list([row("a")]), inboxChannels: [{ id: "c1", createdAt: "t", name }] })
  expect(patchOf(ch("old"), ch("old"))).toBeNull()
  const patch = patchOf(ch("old"), ch("new"))
  expect(patch?.inboxChannels).toEqual([{ id: "c1", createdAt: "t", name: "new" }])
  expect(applyTasksPatch(ch("old"), patch as never).inboxChannels).toEqual(ch("new").inboxChannels)
})

test("only an update that carries nothing but the inbox stamp counts as one, whatever fields come later", () => {
  const stamp = { from: 1, rev: 2, inboxStamp: 7 }
  expect(isStampPatch({ ...stamp, tasks: undefined })).toBe(true)
  expect(isStampPatch({ from: 1, rev: 2 })).toBe(false)
  for (const more of [{ gates: [] }, { archivedKey: "k" }, { fieldAddedLater: 0 }])
    expect(isStampPatch({ ...stamp, ...more } as never)).toBe(false)
})

test("a background archive that failed reaches open pages, and so does its end", () => {
  const failing = (farArchives: unknown[]) => ({ ...list([row("a")]), farArchives }) as unknown as TasksPayload
  const problem = { id: "j", machine: "far", refused: [], failed: [{ taskId: "a", error: "offline" }] }
  const came = patchOf(failing([]), failing([problem]))
  expect(applyTasksPatch(failing([]), came as never).farArchives).toEqual([problem] as never)
  const went = patchOf(failing([problem]), failing([]))
  expect(applyTasksPatch(failing([problem]), went as never).farArchives).toEqual([])
})
