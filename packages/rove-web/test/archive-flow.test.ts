import { afterEach, beforeEach, expect, test } from "bun:test"
import type { ReactElement } from "react"
import type { ArchivePreflightRow, TaskRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "../src/bridge.ts"
import { t } from "../src/i18n/index.ts"
import type { AppModel } from "../src/model.ts"
import { archiveFlow, archiveMany } from "../src/sessions/archive/archive-flow.tsx"
import { archivePlan, archiveRisk, togglePick } from "../src/sessions/archive/archive-plan.ts"
import { dialog, dismissGoneTaskToasts, toasts } from "../src/ui.ts"

const ALIVE = { "tab-1": { kind: "idle", since: 0, alive: true, restored: false, tracked: true } } as const

function fixture(rows: Partial<TaskRow>[], checked: ArchivePreflightRow[] = [], gates: object[] = []) {
  const tasks = rows.map((row) => ({ label: row.id, ...row })) as TaskRow[]
  const writes: Record<string, unknown>[] = []
  const selected: unknown[] = []
  const request = async (op: string, args: Record<string, unknown>) => {
    if (op === "task.archivePreflight") return { tasks: checked }
    writes.push(args)
    return { changed: [args.taskId, `${args.taskId}-hidden`] }
  }
  const model = {
    remote: { get: () => [] },
    tasks: { get: () => ({ tasks, gates }) },
    tabs: { get: () => ({}) },
    selection: { get: () => ({ taskId: "a", tabId: "tab-1" }) },
    select: (...args: unknown[]) => selected.push(args),
    client: { request },
    optimistic: (_edit: unknown, send: () => Promise<unknown>) => send(),
    act: request,
  } as unknown as AppModel
  return { model, tasks, writes, selected }
}

type Confirm = ReactElement<{ title: string; body: string; onConfirm: () => Promise<void> }>
const asked = () => (dialog.get() as Confirm | null)?.props

const clear = () => {
  dialog.set(null)
  toasts.set([])
}
const page = { window: globalThis.window, document: globalThis.document, HTMLElement: globalThis.HTMLElement }
beforeEach(() => {
  Object.assign(globalThis, {
    window: { setTimeout: () => 0 },
    HTMLElement: class {},
    document: { activeElement: null, body: null },
  })
  clear()
})
afterEach(() => {
  clear()
  Object.assign(globalThis, page)
})

test("an idle session with a live terminal can be archived; a busy, asking or holding one cannot", () => {
  const { model } = fixture(
    [
      { id: "open", tabStatus: ALIVE },
      { id: "working", activity: { state: "running", forMs: 10 } },
      { id: "approval", activity: { state: "permission_needed", forMs: 10 } },
      { id: "asked" },
      { id: "queued" },
    ],
    [],
    [{ taskId: "asked", status: "open" }],
  )
  const all = new Set(["open", "working", "approval", "asked", "queued"])
  const { chosen, blocked } = archivePlan(model, all, [{ taskId: "queued", live: 1, blocked: "queued" }])
  expect(chosen.map((task) => task.id)).toEqual(["open"])
  expect(blocked.get("working")).toBe(t("menu.archiveWorking"))
  expect(blocked.get("approval")).toBe(t("menu.archiveWaiting"))
  expect(blocked.get("asked")).toBe(t("menu.archiveWaiting"))
  expect(blocked.get("queued")).toBe(t("menu.archiveQueued"))
})

test("a working grandchild keeps its parents, and ticking follows the tree", () => {
  const rows: Partial<TaskRow>[] = [{ id: "a" }, { id: "b", parentTaskId: "a" }, { id: "c", parentTaskId: "b" }]
  const { model, tasks } = fixture(rows)
  const picked = togglePick(tasks, new Set(), "a")
  expect([...picked]).toEqual(["a", "b", "c"])
  expect([...togglePick(tasks, picked, "c")]).toEqual([])
  expect(archivePlan(model, picked).roots.map((task) => task.id)).toEqual(["a"])
  const busy = fixture([rows[0] ?? {}, rows[1] ?? {}, { ...rows[2], activity: { state: "running", forMs: 1 } }])
  expect(archivePlan(busy.model, picked).chosen).toEqual([])
  expect(archivePlan(busy.model, picked).blocked.get("a")).toContain("c")
})

test("archiving several names what goes, what goes along, what stops and what is skipped, before anything is sent", async () => {
  const { model, tasks, writes, selected } = fixture(
    [{ id: "a", tabStatus: ALIVE }, { id: "kid", parentTaskId: "a" }, { id: "b" }, { id: "busy" }],
    [
      { taskId: "a", live: 1, lost: true, backgroundUnknown: true },
      { taskId: "kid", live: 0 },
      { taskId: "b", live: 0 },
      { taskId: "busy", live: 1, blocked: "background" },
    ],
  )
  await archiveMany(
    model,
    tasks.filter((task) => task.id !== "kid"),
  )
  const box = asked()
  expect(writes).toEqual([])
  expect(box?.title).toBe(t("menu.archiveAsk", { count: 3 }))
  expect(box?.body).toContain(`${t("menu.archiveAlong")}\nkid`)
  expect(box?.body).toContain(t("menu.archiveStopsOne"))
  expect(box?.body).toContain(`${t("menu.archiveLostAndUnknown")}\na`)
  expect(box?.body.split("\n").filter((line) => line === "a")).toHaveLength(1)
  expect(box?.body).toContain(`busy · ${t("menu.archiveBackground")}`)

  await box?.onConfirm()
  expect(writes.map((args) => args.taskId)).toEqual(["a", "b"])
  expect(writes.every((args) => args.archived === true && args.force === undefined)).toBe(true)

  writes.length = 0
  toasts.get()[0]?.action?.run()
  await Bun.sleep(0)
  expect(writes).toEqual([
    { taskId: "a", archived: false, only: ["a", "a-hidden"] },
    { taskId: "b", archived: false, only: ["b", "b-hidden"] },
  ])
  await Bun.sleep(0)
  expect(selected).toEqual([["a", "tab-1"]])
})

test("a session with something to warn about is named under that warning only", async () => {
  const { model, tasks } = fixture(
    [{ id: "gone" }, { id: "unsure" }, { id: "fine" }],
    [
      { taskId: "gone", live: 0, lost: true },
      { taskId: "unsure", live: 1, backgroundUnknown: true },
      { taskId: "fine", live: 0 },
    ],
  )
  await archiveMany(model, tasks)
  expect(asked()?.body).toBe(
    [
      "fine",
      t("menu.archiveStopsOne"),
      `${t("menu.archiveLost")}\ngone`,
      `${t("menu.archiveBackgroundUnknown")}\nunsure`,
    ].join("\n\n"),
  )
})

test("nothing is sent when every picked session is busy", async () => {
  const { model, tasks, writes } = fixture([
    { id: "a", activity: { state: "running", forMs: 1 } },
    { id: "b", activity: { state: "running", forMs: 1 } },
  ])
  await archiveMany(model, tasks)
  expect(dialog.get()).toBeNull()
  expect(writes).toEqual([])
  expect(toasts.get()[0]?.text).toContain(t("menu.archiveWorking"))
})

test("one idle session goes at once with an undo; one that would lose its conversation is asked about first", async () => {
  const idle = fixture([{ id: "a", tabStatus: ALIVE }], [{ taskId: "a", live: 1 }])
  await archiveFlow(idle.model, idle.tasks[0] as TaskRow)
  expect(idle.writes).toEqual([{ taskId: "a", archived: true }])
  dismissGoneTaskToasts(new Set())
  expect(toasts.get()[0]?.action?.label).toBeDefined()
  clear()
  const lost = fixture([{ id: "a", tabStatus: ALIVE }], [{ taskId: "a", live: 1, lost: true }])
  await archiveFlow(lost.model, lost.tasks[0] as TaskRow)
  expect(lost.writes).toEqual([])
  expect(asked()?.body).toContain(t("menu.archiveLost"))
})

test("archiving a session and keeping its children offers an undo that puts them back", async () => {
  const { model, tasks, writes } = fixture([{ id: "a" }, { id: "kid", parentTaskId: "a" }])
  const act = model.act
  Object.assign(model, {
    act: async (op: string, args: Record<string, unknown>) => {
      await act(op, args)
      return { changed: ["a"], promoted: ["kid"] }
    },
  })
  await archiveFlow(model, tasks[0] as TaskRow)
  await asked()?.onConfirm()
  writes.length = 0
  toasts.get()[0]?.action?.run()
  await Bun.sleep(0)
  expect(writes).toEqual([{ taskId: "a", archived: false, only: ["a"], adopt: ["kid"] }])
})

test("a live session nobody could check is skipped in a batch and asked about alone", async () => {
  const { model, tasks, writes } = fixture([{ id: "a", tabStatus: ALIVE }, { id: "b" }])
  await archiveMany(model, tasks)
  expect(asked()?.title).toBe(t("menu.archiveAskOne"))
  expect(asked()?.body).toContain(`a · ${t("menu.archiveUnread")}`)
  clear()
  await archiveFlow(model, tasks[0] as TaskRow)
  expect(asked()?.body).toContain(t("menu.archiveUnread"))
  expect(writes).toEqual([])
})

test("merged sessions with unreadable or dirty checkouts do not look clean", () => {
  const risk = (changes?: TaskRow["changes"]) => archiveRisk({ changes, pr: { lifecycle: "merged" } } as TaskRow)
  expect(risk({ added: 0, deleted: 0 })).toBeNull()
  expect(risk({ added: 0, deleted: 1 })).toBe(t("menu.archiveDirty"))
  expect(risk({ unreadable: true })).toBe(t("menu.archiveUnknown"))
  expect(risk()).toBe(t("menu.archiveUnknown"))
})

test("an archive the other computer never answered is not called a failure", async () => {
  const { model, tasks } = fixture([{ id: "a" }])
  const lost = new BridgeRequestError("MACHINE_NO_ANSWER", "may or may not have happened", {})
  Object.assign(model, { act: async () => Promise.reject(lost) })
  await archiveFlow(model, tasks[0] as TaskRow)
  expect(toasts.get()[0]?.text).toBe(lost.message)
})
