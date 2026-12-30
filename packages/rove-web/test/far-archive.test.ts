import { afterEach, beforeEach, expect, test } from "bun:test"
import type { ReactElement } from "react"
import type { FarArchiveProblem, TaskRow, TasksPayload } from "rove-bridge/protocol"
import { keepAttempt } from "../src/diff/compare-keep.tsx"
import { t } from "../src/i18n/index.ts"
import type { TasksEdit } from "../src/lib/optimistic.ts"
import type { AppModel } from "../src/model.ts"
import { archiveFlow, archiveMany } from "../src/sessions/archive/archive-flow.tsx"
import { watchFarArchives } from "../src/sessions/archive/far-archive.tsx"
import { deleteTaskDialog } from "../src/sessions/task-flows.tsx"
import { createStore } from "../src/store.ts"
import { dialog, toasts } from "../src/ui.ts"

const page = { window: globalThis.window, document: globalThis.document, HTMLElement: globalThis.HTMLElement }
class Field {
  isContentEditable = false
  matches = () => true
  closest = () => null
}
const clear = () => {
  dialog.set(null)
  toasts.set([])
}
beforeEach(() => {
  Object.assign(globalThis, {
    window: { setTimeout: () => 0 },
    HTMLElement: Field,
    document: { activeElement: null, body: null, visibilityState: "visible", addEventListener() {} },
  })
  clear()
})
afterEach(() => {
  clear()
  Object.assign(globalThis, page)
})

function fixture(rows: (Partial<TaskRow> & { on?: string })[], farArchives: FarArchiveProblem[] | undefined = []) {
  const tasks = rows.map(({ on, ...row }) => ({
    label: row.id,
    ...row,
    ...(on ? { machine: { id: on, label: `${on}-pc` } } : {}),
  })) as TaskRow[]
  const sent: { op: string; args: Record<string, unknown> }[] = []
  const edits: TasksEdit[] = []
  const request = (op: string, args: Record<string, unknown>) => {
    sent.push({ op, args })
    if (op === "machines.list") return Promise.resolve({ machines: [] })
    return op.endsWith("Far") || op === "task.archiveFarEnd"
      ? new Promise(() => {})
      : Promise.resolve({ tasks: [], changed: [args.taskId] })
  }
  const store = createStore({ tasks, attention: [], gates: [], farArchives } as unknown as TasksPayload)
  const model = {
    remote: { get: () => [] },
    tasks: store,
    tabs: { get: () => ({}) },
    selection: { get: () => ({ taskId: null, tabId: null }) },
    select() {},
    hasLiveTasks: () => true,
    client: { request },
    optimistic: (edit: TasksEdit, send: () => Promise<unknown>) => {
      edits.push(edit)
      return send()
    },
    act: request,
  } as unknown as AppModel
  const listed = (payload: Partial<TasksPayload> = {}) =>
    edits.reduce((next, edit) => edit(next), { ...store.get(), ...payload }).tasks.map((task) => task.id)
  return { model, tasks, sent, listed, store }
}

type Confirm = ReactElement<{ title: string; body: string; onConfirm: () => Promise<void> }>
const asked = () => (dialog.get() as Confirm | null)?.props

test("a session on another computer folds at once and nothing waits for that computer", async () => {
  const { model, tasks, sent, listed } = fixture([
    { id: "a", on: "far" },
    { id: "kid", parentTaskId: "a", on: "far" },
    { id: "b" },
  ])
  await archiveFlow(model, tasks[1] as TaskRow)
  expect(sent).toEqual([
    { op: "task.archiveFar", args: { once: expect.any(String), machine: "far", taskIds: ["kid"] } },
  ])
  expect(listed()).toEqual(["a", "b"])
  expect(toasts.get()).toHaveLength(1)
})

test("one it can already see working is asked about before anything is sent, and only that answer forces it", async () => {
  const { model, tasks, sent } = fixture([{ id: "a", on: "far", activity: { state: "running", forMs: 1 } }])
  await archiveFlow(model, tasks[0] as TaskRow)
  expect(sent).toEqual([])
  await asked()?.onConfirm()
  expect(sent.map((one) => one.args.force)).toEqual([true])
})

const SEVERAL = [{ id: "a", on: "far" }, { id: "b", on: "far" }, { id: "c", on: "deck" }, { id: "d" }]
const archived = (sent: ReturnType<typeof fixture>["sent"]) =>
  sent
    .filter(({ op }) => op !== "task.archivePreflight")
    .map(({ op, args }) => [op, args.machine, args.taskIds ?? args.taskId])

test("several sessions with nothing to warn about go at once, one request per computer, with Undo", async () => {
  const { model, tasks, sent } = fixture(SEVERAL)
  await archiveMany(model, tasks)
  expect(asked()).toBeUndefined()
  expect(archived(sent)).toEqual([
    ["task.archiveFar", "far", ["a", "b"]],
    ["task.archiveFar", "deck", ["c"]],
    ["task.archive", undefined, "d"],
  ])
  expect(toasts.get()[0]?.text).toBe(t("menu.archivedMany", { count: 4 }))
  expect(toasts.get()[0]?.action).toBeDefined()
})

test("several sessions with one working are asked about before anything is sent", async () => {
  const { model, tasks, sent } = fixture([
    ...SEVERAL.slice(0, 3),
    { id: "d", activity: { state: "running", forMs: 1 } },
  ])
  await archiveMany(model, tasks)
  expect(archived(sent)).toEqual([])
  await asked()?.onConfirm()
  expect(archived(sent)).toEqual([
    ["task.archiveFar", "far", ["a", "b"]],
    ["task.archiveFar", "deck", ["c"]],
  ])
})

test("undo lists the row again before the first request was answered", async () => {
  const { model, tasks, listed } = fixture([{ id: "a", on: "far" }])
  await archiveFlow(model, tasks[0] as TaskRow)
  expect(listed()).toEqual([])
  toasts.get()[0]?.action?.run()
  expect(listed()).toEqual(["a"])
  expect(listed({ tasks: [], archived: tasks })).toEqual(["a"])
})

test("a refused archive brings the row back for good and offers the confirm", async () => {
  const { model, tasks, sent, listed, store } = fixture([{ id: "a", on: "far" }])
  watchFarArchives(model)
  await archiveFlow(model, tasks[0] as TaskRow)
  const id = String(sent[0]?.args.once)
  const problem = { id, machine: "far", refused: [{ taskId: "a", rows: [] }], failed: [] }
  store.set({ ...(store.get() as TasksPayload), farArchives: [problem] })
  expect(listed()).toEqual(["a"])
  expect(listed({ farArchives: [] })).toEqual(["a"])
  expect(sent.at(-1)).toEqual({ op: "task.archiveFarEnd", args: { once: `${id}-seen`, id } })
  expect(asked()?.body).toContain("far-pc")
  await asked()?.onConfirm()
  expect(sent.at(-1)?.args).toMatchObject({ machine: "far", taskIds: ["a"], force: true })
})

test("a confirm that arrives while the person types waits behind a toast", () => {
  const field = new Field()
  Object.assign(document, { activeElement: field })
  const lost = {
    id: "j",
    machine: "far",
    refused: [{ taskId: "a", rows: [{ taskId: "a", live: 1, lost: true as const }] }],
    failed: [],
  }
  const { model, sent } = fixture([{ id: "a", on: "far" }], [lost])
  watchFarArchives(model)
  expect(dialog.get()).toBeNull()
  toasts.get()[0]?.action?.run()
  void asked()?.onConfirm()
  expect(sent.at(-1)?.args).toMatchObject({ sure: true })
  expect(sent.at(-1)?.args.force).toBeUndefined()
})

test("a failure names the computer and the session, and its button sends it again", () => {
  const failed = [{ taskId: "a", error: "x", code: "MACHINE_UNREACHABLE" }]
  const { model, sent } = fixture([{ id: "a", on: "far" }], [{ id: "j", machine: "far", refused: [], failed }])
  watchFarArchives(model)
  const toast = toasts.get()[0]
  expect(toast?.text).toBe(
    t("menu.archiveFarFailed", { names: "a", machine: "far-pc", error: t("menu.archiveFarOffline") }),
  )
  toast?.action?.run()
  expect(sent.at(-1)).toMatchObject({ op: "task.archiveFar", args: { taskIds: ["a"] } })
})

test("a bridge without background archiving keeps the old request", async () => {
  const { model, tasks, sent, store } = fixture([{ id: "a", on: "far" }])
  store.set({ ...(store.get() as TasksPayload), farArchives: undefined })
  await archiveFlow(model, tasks[0] as TaskRow)
  expect(sent.map((one) => one.op)).toEqual(["task.archive"])
})

const dirty = (id: string) => ({
  id,
  machine: "far",
  remove: true as const,
  gone: [],
  refused: [{ taskId: "a", rows: [], reason: "task a worktree has 2 files" }],
  failed: [],
})

test("removing a session on another computer closes the dialog and folds the row without waiting", async () => {
  const { model, tasks, sent, listed, store } = fixture([{ id: "a", on: "far" }, { id: "b" }])
  watchFarArchives(model)
  await (deleteTaskDialog(model, tasks[0] as TaskRow) as Confirm).props.onConfirm()
  expect(sent).toEqual([{ op: "task.deleteFar", args: { once: expect.any(String), machine: "far", taskIds: ["a"] } }])
  expect(listed()).toEqual(["b"])
  store.set({ ...(store.get() as TasksPayload), farArchives: [dirty(String(sent[0]?.args.once))] })
  expect(listed()).toEqual(["a", "b"])
  expect(asked()?.body).toContain("a · worktree has 2 files")
  expect(sent.filter((one) => one.args.force)).toEqual([])
  await asked()?.onConfirm()
  expect(sent.at(-1)).toMatchObject({ op: "task.deleteFar", args: { taskIds: ["a"], force: true } })
})

test("trying a failed removal again never forces it, whatever was sent before", () => {
  const failed = [{ taskId: "a", error: "x", code: "MACHINE_UNREACHABLE" }]
  const { model, sent } = fixture([{ id: "a", on: "far" }], [{ ...dirty("j"), refused: [], failed }])
  watchFarArchives(model)
  expect(toasts.get()[0]?.text).toContain("far-pc")
  toasts.get()[0]?.action?.run()
  expect(sent.at(-1)).toMatchObject({ op: "task.deleteFar", args: { taskIds: ["a"] } })
  expect(sent.at(-1)?.args.force).toBeUndefined()
})

test("a removal that went well says nothing", () => {
  const { model, sent } = fixture([], [{ ...dirty("j"), refused: [], gone: ["a"] }])
  watchFarArchives(model)
  expect(toasts.get()).toEqual([])
  expect(dialog.get()).toBeNull()
  expect(sent.map((one) => one.op)).toEqual(["task.archiveFarEnd"])
})

test("keeping one attempt archives the others on that computer in the background, forcing only the ones named busy", async () => {
  const { model, tasks, sent } = fixture([
    { id: "a", on: "far" },
    { id: "b", on: "far" },
    { id: "c", on: "far", activity: { state: "running", forMs: 1 } },
  ])
  await keepAttempt(model, tasks[0] as TaskRow, tasks)
  await asked()?.onConfirm()
  expect(sent.filter((one) => one.op === "task.archiveFar").map((one) => [one.args.taskIds, one.args.force])).toEqual([
    [["b"], undefined],
    [["c"], true],
  ])
})

test("keeping one of a round on another computer archives the idle others with no question, and Undo lists them again", async () => {
  const { model, tasks, sent, listed } = fixture([
    { id: "a", on: "far" },
    { id: "b", on: "far" },
    { id: "c", on: "far" },
  ])
  await keepAttempt(model, tasks[0] as TaskRow, tasks)
  expect(dialog.get()).toBeNull()
  expect(sent.filter((one) => one.op === "task.archiveFar").map((one) => one.args.taskIds)).toEqual([["b", "c"]])
  expect(listed()).toEqual(["a"])
  toasts.get()[0]?.action?.run()
  expect(listed().sort()).toEqual(["a", "b", "c"])
})
