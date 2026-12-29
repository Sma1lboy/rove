import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test"
import { useSubmit } from "@sma1lboy/rove-ui/dialog.tsx"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow } from "rove-bridge/protocol"

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  writable: true,
  value: { getItem: () => null, setItem() {}, removeItem() {} },
})
const { BridgeClient } = await import("../src/bridge.ts")
const { setObservedCompactWindow } = await import("../src/bots/bot-model.ts")
const { t } = await import("../src/i18n/index.ts")
const { AppModel } = await import("../src/model.ts")
const { moveRow, moveTaskBy } = await import("../src/rail/move-mode.ts")
const { cycleTaskEngine } = await import("../src/rail/rail-keys.ts")
const { projectMenu, taskMenu } = await import("../src/rail/row-actions.tsx")
const { archiveFlow } = await import("../src/sessions/archive/archive-flow.tsx")
const { fixChecksFlow, syncBaseFlow } = await import("../src/sessions/task-flows.tsx")
const { prefsStore, setPref } = await import("../src/settings/prefs.ts")
const { headlessLive } = await import("../src/transcript/headless-live.ts")
const { toasts } = await import("../src/ui.ts")

const page = { window: globalThis.window, sessionStorage: globalThis.sessionStorage }
beforeEach(() => {
  Object.assign(globalThis, {
    window: { setTimeout: () => 0 },
    sessionStorage: undefined,
    CSS: { supports: () => false },
  })
  toasts.set([])
})
afterEach(() => {
  mock.restore()
  Object.assign(globalThis, page)
  headlessLive.set({})
  toasts.set([])
})

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

async function harness(rows: Partial<TaskRow>[] = []) {
  const client = new BridgeClient("ws://test", "test")
  client.conn.set({ state: "open", hello: null, failures: 0 })
  const calls: Array<{
    op: string
    args: Record<string, unknown>
    resolve: (value: unknown) => void
    reject: (error: Error) => void
  }> = []
  spyOn(client, "request").mockImplementation(
    <T>(op: string, args: Record<string, unknown> = {}) =>
      new Promise<T>((resolve, reject) => calls.push({ op, args, resolve: (value) => resolve(value as T), reject })),
  )
  spyOn(client, "on").mockImplementation(() => () => {})
  const model = new AppModel(client)
  const tasks = rows.map((row, i) => ({ label: row.id, repo: "/a", rank: i, order: i, ...row }) as TaskRow)
  calls[0]?.resolve({ tasks, attention: [] })
  await flush()
  calls.length = 0
  const ids = () =>
    [...(model.tasks.get()?.tasks ?? [])].sort((a, b) => (a.order ?? a.rank) - (b.order ?? b.rank)).map((r) => r.id)
  const sent = (op: string) => calls.filter((call) => call.op === op)
  return { model, client, calls, ids, sent }
}

test("two settings changed in a row stay changed while the first reply is older than the second click", async () => {
  const { client, calls } = await harness()
  const before = prefsStore.get().prefs
  const pref = () => prefsStore.get().prefs
  const toast = setPref(client, "notifyToast", !before.notifyToast)
  const sound = setPref(client, "notifySound", !before.notifySound)
  calls[0]?.resolve({ prefs: { ...before, notifyToast: !before.notifyToast } })
  await toast
  expect(pref().notifySound).toBe(!before.notifySound)
  calls[1]?.reject(new Error("no"))
  await sound
  expect(pref().notifySound).toBe(before.notifySound)
  expect(pref().notifyToast).toBe(!before.notifyToast)
})

test("an earlier failure for one setting does not undo a later click on it", async () => {
  const { client, calls } = await harness()
  const before = prefsStore.get().prefs.notifySound
  const first = setPref(client, "notifySound", !before)
  const second = setPref(client, "notifySound", before)
  calls[0]?.reject(new Error("no"))
  await first
  expect(prefsStore.get().prefs.notifySound).toBe(before)
  calls[1]?.resolve({ prefs: { notifySound: before } })
  await second
  expect(prefsStore.get().prefs.notifySound).toBe(before)
})

test("Enter pressed again while a dialog is saving sends nothing more", () => {
  let submit: ReturnType<typeof useSubmit>["submit"] | undefined
  const Probe = () => {
    submit = useSubmit(() => {}).submit
    return null
  }
  renderToStaticMarkup(createElement(Probe))
  let sent = 0
  const save = () => {
    sent++
    return new Promise<void>(() => {})
  }
  void submit?.(save)
  void submit?.(save)
  expect(sent).toBe(1)
})

const said = () => toasts.get().map((item) => item.text)

test("sync with base and fix checks say they are working, and a second press sends nothing", async () => {
  const { model, sent, calls } = await harness([{ id: "a" }])
  void syncBaseFlow(model, "a")
  void syncBaseFlow(model, "a")
  void fixChecksFlow(model, "a")
  void fixChecksFlow(model, "a")
  await flush()
  expect(sent("task.syncBase").length).toBe(1)
  expect(sent("task.fixChecks").length).toBe(1)
  expect(said()).toEqual([t("taskops.syncing"), t("taskops.fixSending")])
  for (const call of calls) call.resolve({ baseRef: "main", alreadyCurrent: true, outcome: "sent" })
  await flush()
  expect(said()).not.toContain(t("taskops.syncing"))
  expect(said()).not.toContain(t("taskops.fixSending"))
})

test("archive says it is checking at once and asks the bridge once", async () => {
  const alive = { "tab-1": { kind: "idle", since: 0, alive: true, restored: false, tracked: true } }
  const { model, sent } = await harness([{ id: "a", tabStatus: alive as never }])
  const task = model.tasks.get()?.tasks[0] as TaskRow
  void archiveFlow(model, task)
  void archiveFlow(model, task)
  expect(said()).toEqual([t("taskops.archiveChecking")])
  expect(sent("task.archivePreflight").length).toBe(1)
})

test("keyboard moves draw on the press, each from where the last one left the row", async () => {
  const { model, ids, sent } = await harness([{ id: "a" }, { id: "b" }, { id: "c" }])
  const row = () => ({ kind: "task", task: model.tasks.get()?.tasks.find((r) => r.id === "a") }) as never
  void moveRow(model, row(), 1)
  expect(ids()).toEqual(["b", "a", "c"])
  void moveRow(model, row(), 1)
  expect(ids()).toEqual(["b", "c", "a"])
  expect(sent("task.move").length).toBe(2)
  void moveTaskBy(model, "a", -2)
  expect(ids()).toEqual(["a", "b", "c"])
})

test("a project moved from its menu is moved before the reply", async () => {
  const { model, ids } = await harness([{ id: "a1" }, { id: "b1", repo: "/b" }, { id: "b2", repo: "/b" }])
  const info = { label: "b", local: true, top: "/a", above: "/a", below: null }
  projectMenu(model, "/b", info)
    .find((item) => item.label && item.section === "edit")
    ?.run?.()
  expect(ids()).toEqual(["b1", "b2", "a1"])
})

test("move out draws on the click, and a refusal comes back and is said", async () => {
  const { model, calls } = await harness([{ id: "p" }, { id: "a", repo: "/b", parentTaskId: "p" }])
  const parent = () => model.tasks.get()?.tasks.find((r) => r.id === "a")?.parentTaskId
  const task = model.tasks.get()?.tasks[1] as TaskRow
  const items = taskMenu(model, task, null).flatMap((item) => [item, ...(item.children ?? [])])
  items.find((item) => item.label?.startsWith("Move out"))?.run?.()
  expect(parent()).toBeUndefined()
  calls.find((call) => call.op === "task.moveOut")?.reject(new Error("nope"))
  await flush()
  expect(parent()).toBe("p")
  expect(said().join()).toContain("nope")
})

test("cycling the engine twice before the replies goes two engines on", async () => {
  const { model, sent, calls } = await harness([{ id: "a", engine: { id: "one", name: "One" } }])
  const row = { kind: "task", task: model.tasks.get()?.tasks[0] } as never
  void cycleTaskEngine(model, row)
  void cycleTaskEngine(model, row)
  const engines = ["one", "two", "three"].map((id) => ({ id, name: id, ready: true, enabled: true }))
  for (const call of calls) call.resolve({ engines })
  await flush()
  expect(sent("task.setCommand").map((call) => call.args.engine)).toEqual(["two", "three"])
})

test("Max mode stays on after the bridge accepts it, ahead of the next live update", () => {
  headlessLive.set({ "a:tab-1": { compactWindow: null } as never })
  setObservedCompactWindow("a:tab-1", 1_000_000)
  expect(headlessLive.get()["a:tab-1"]?.compactWindow).toBe(1_000_000)
})
