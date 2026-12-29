import { afterEach, beforeEach, expect, jest, mock, spyOn, test } from "bun:test"
import { useSubmit } from "@sma1lboy/rove-ui/dialog.tsx"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { AttentionRow, TaskRow } from "rove-bridge/protocol"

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
const { openTab, openScratchShell } = await import("../src/sessions/task-dialogs.tsx")
const { keepAttempt } = await import("../src/diff/compare-keep.tsx")
const { fixChecksFlow, syncBaseFlow } = await import("../src/sessions/task-flows.tsx")
const { openingTabs } = await import("../src/sessions/tabs/opening-tabs.ts")
const { prefsStore, setPref } = await import("../src/settings/prefs.ts")
const { updateEpisode } = await import("../src/inbox/inbox-open.ts")
const { headlessLive } = await import("../src/transcript/headless-live.ts")
const { pressing } = await import("../src/lib/press/once.ts")
const { tc } = await import("../src/shell/tui-copy.ts")
const { toasts } = await import("../src/ui.ts")

const page = { window: globalThis.window, sessionStorage: globalThis.sessionStorage }
beforeEach(() => {
  Object.assign(globalThis, {
    window: { setTimeout: () => 0 },
    sessionStorage: undefined,
    CSS: { supports: () => false },
  })
  toasts.set([])
  pressing.set({})
})
afterEach(() => {
  jest.useRealTimers()
  mock.restore()
  Object.assign(globalThis, page)
  headlessLive.set({})
  toasts.set([])
  pressing.set({})
})

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

async function harness(rows: Partial<TaskRow>[] = [], attention: AttentionRow[] = []) {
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
  calls[0]?.resolve({ tasks, attention })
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
  const first = setPref(client, "toast", !before.toast)
  const sound = setPref(client, "sound", !before.sound)
  calls[0]?.resolve({ prefs: { ...before, toast: !before.toast } })
  await first
  expect(pref().sound).toBe(!before.sound)
  calls[1]?.reject(new Error("no"))
  await sound
  expect(pref().sound).toBe(before.sound)
  expect(pref().toast).toBe(!before.toast)
})

test("an earlier failure for one setting does not undo a later click on it", async () => {
  const { client, calls } = await harness()
  const before = prefsStore.get().prefs.sound
  const first = setPref(client, "sound", !before)
  const second = setPref(client, "sound", before)
  calls[0]?.reject(new Error("no"))
  await first
  expect(prefsStore.get().prefs.sound).toBe(before)
  calls[1]?.resolve({ prefs: { sound: before } })
  await second
  expect(prefsStore.get().prefs.sound).toBe(before)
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

const settle = async (ms = 0) => {
  jest.advanceTimersByTime(ms)
  for (let i = 0; i < 8; i++) await Promise.resolve()
}

test("sync with base and fix checks show on the row at once and fall back to a named toast after 300ms", async () => {
  const { model, sent, calls } = await harness([{ id: "a" }, { id: "b" }])
  jest.useFakeTimers()
  void syncBaseFlow(model, "a")
  void syncBaseFlow(model, "a")
  void fixChecksFlow(model, "b")
  void fixChecksFlow(model, "b")
  expect(sent("task.syncBase").length).toBe(1)
  expect(sent("task.fixChecks").length).toBe(1)
  expect(pressing.get().a).toBe(t("taskops.syncing", { title: "a" }))
  expect(pressing.get().b).toBe(t("taskops.fixSending", { title: "b" }))
  expect(said()).toEqual([])
  await settle(299)
  expect(said()).toEqual([])
  await settle(1)
  expect(said()).toEqual([t("taskops.syncing", { title: "a" }), t("taskops.fixSending", { title: "b" })])
  calls[0]?.resolve({ baseRef: "main", alreadyCurrent: true })
  calls[1]?.resolve({ outcome: "sent" })
  await settle()
  expect(said()).toEqual([tc("tasks", "sync.alreadyCurrent", { base: "main", title: "a" }), t("taskops.fixSent")])
  expect(pressing.get().a).toBeUndefined()
  expect(pressing.get().b).toBeUndefined()
})

test("an action that finishes before 300ms never shows its waiting toast", async () => {
  const { model, calls } = await harness([{ id: "c" }])
  jest.useFakeTimers()
  void syncBaseFlow(model, "c")
  calls[0]?.resolve({ baseRef: "main", alreadyCurrent: false })
  await settle()
  expect(said()).not.toContain(t("taskops.syncing", { title: "c" }))
  expect(said()).toEqual([tc("tasks", "sync.done", { base: "main", title: "c" })])
})

test("an action that finishes after 300ms replaces its waiting toast in place", async () => {
  const { model, calls } = await harness([{ id: "d" }])
  jest.useFakeTimers()
  void syncBaseFlow(model, "d")
  await settle(300)
  const waiting = toasts.get()
  expect(waiting).toHaveLength(1)
  const id = waiting[0]?.id
  calls[0]?.resolve({ baseRef: "main", alreadyCurrent: false })
  await settle()
  expect(toasts.get()).toHaveLength(1)
  expect(toasts.get()[0]?.id).toBe(id)
  expect(toasts.get()[0]?.text).toBe(tc("tasks", "sync.done", { base: "main", title: "d" }))
})

test("the same action run again replaces its old result and never stacks waiting toasts", async () => {
  const { model, calls } = await harness([{ id: "e" }])
  jest.useFakeTimers()
  void syncBaseFlow(model, "e")
  calls[0]?.resolve({ baseRef: "main", alreadyCurrent: true })
  await settle()
  expect(said()).toHaveLength(1)
  void syncBaseFlow(model, "e")
  await settle(299)
  expect(toasts.get().filter((item) => item.about === "sync:e").length).toBeLessThanOrEqual(1)
  expect(said()).toEqual([])
  await settle(1)
  expect(said()).toEqual([t("taskops.syncing", { title: "e" })])
})

test("archive shows on the row at once and asks the bridge once", async () => {
  const alive = { "tab-1": { kind: "idle", since: 0, alive: true, restored: false, tracked: true } }
  const { model, sent } = await harness([{ id: "f", label: "Alpha", tabStatus: alive as never }])
  const task = model.tasks.get()?.tasks[0] as TaskRow
  jest.useFakeTimers()
  void archiveFlow(model, task)
  void archiveFlow(model, task)
  expect(pressing.get().f).toBe(t("taskops.archiveChecking", { title: "Alpha" }))
  expect(said()).toEqual([])
  expect(sent("task.archivePreflight").length).toBe(1)
  await settle(300)
  expect(said()).toEqual([t("taskops.archiveChecking", { title: "Alpha" })])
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

test("starting a scheduled session now hides the schedule before the reply, and puts it back on failure", async () => {
  const at = "2026-12-30T09:00:00.000Z"
  const { model, calls } = await harness([{ id: "s", startsAt: at }])
  const task = () => model.tasks.get()?.tasks[0] as TaskRow
  taskMenu(model, task(), null)
    .find((item) => item.label === t("menu.startNow"))
    ?.run?.()
  expect(task().startsAt).toBeUndefined()
  calls.find((call) => call.op === "task.startScheduledNow")?.reject(new Error("nope"))
  await flush()
  expect(task().startsAt).toBe(at)
  expect(said().join()).toContain("nope")
  taskMenu(model, task(), null)
    .find((item) => item.label === t("menu.cancelStart"))
    ?.run?.()
  expect(task().startsAt).toBeUndefined()
  calls.find((call) => call.op === "task.cancelScheduledStart")?.resolve({})
  await flush()
  expect(task().startsAt).toBeUndefined()
})

test("opening a tab shows a placeholder until its reply lands, and clears it on failure", async () => {
  const { model, calls } = await harness([{ id: "a" }])
  openingTabs.set({})
  const one = openTab(model, "a", { kind: "shell" })
  expect(openingTabs.get().a?.map((tab) => tab.kind)).toEqual(["shell"])
  expect(calls.find((call) => call.op === "tab.new")?.args.kind).toBe("shell")
  calls.find((call) => call.op === "tab.new")?.resolve({ tabId: "tab-1" })
  await flush()
  expect(openingTabs.get().a).toHaveLength(1)
  calls.find((call) => call.op === "task.tabs")?.resolve({ tabs: [] })
  await one
  expect(openingTabs.get().a).toBeUndefined()
  const two = openTab(model, "a", { kind: "engine" })
  expect(openingTabs.get().a).toHaveLength(1)
  calls
    .filter((call) => call.op === "tab.new")
    .at(-1)
    ?.reject(new Error("no tab"))
  await expect(two).rejects.toThrow("no tab")
  expect(openingTabs.get().a).toBeUndefined()
  const three = openTab(model, "a", { kind: "engine", replaceTab: "tab-1" })
  expect(openingTabs.get().a).toBeUndefined()
  calls
    .filter((call) => call.op === "tab.new")
    .at(-1)
    ?.reject(new Error("replace refused"))
  await expect(three).rejects.toThrow("replace refused")
})

test("a new shell without a row asks once and shows its name after 300ms", async () => {
  const { model, calls } = await harness()
  jest.useFakeTimers()
  const first = openScratchShell(model)
  void openScratchShell(model)
  expect(calls.filter((call) => call.op === "task.openScratch")).toHaveLength(1)
  expect(said()).toEqual([])
  await settle(300)
  expect(said()).toEqual([t("menu.newShell")])
  calls.find((call) => call.op === "task.openScratch")?.resolve({ taskId: "fresh" })
  await settle()
  calls.find((call) => call.op === "tab.new")?.reject(new Error("stop"))
  await expect(first).rejects.toThrow("stop")
})

test("fix checks from the PR strip leaves the waiting mark to the button and says only the result", async () => {
  const { model, calls } = await harness([{ id: "q" }])
  jest.useFakeTimers()
  void fixChecksFlow(model, "q", true)
  expect(pressing.get().q).toBeUndefined()
  await settle(300)
  expect(said()).toEqual([])
  calls[0]?.resolve({ outcome: "sent" })
  await settle()
  expect(said()).toEqual([t("taskops.fixSent")])
})

test("keeping an attempt asks once even when pressed twice", async () => {
  const { model, sent } = await harness([
    { id: "keep-a", kept: false },
    { id: "keep-b", kept: false },
  ])
  const round = model.tasks.get()?.tasks as TaskRow[]
  void keepAttempt(model, round[0] as TaskRow, round)
  void keepAttempt(model, round[0] as TaskRow, round)
  expect(sent("task.keep").length).toBe(1)
  for (const call of sent("task.keep")) call.reject(new Error("stop"))
  await flush()
})

test("Max mode stays on after the bridge accepts it, ahead of the next live update", () => {
  headlessLive.set({ "a:tab-1": { compactWindow: null } as never })
  setObservedCompactWindow("a:tab-1", 1_000_000)
  expect(headlessLive.get()["a:tab-1"]?.compactWindow).toBe(1_000_000)
})

const attentionRow = (patch: Partial<AttentionRow> = {}): AttentionRow =>
  ({
    episodeKey: "e1",
    taskId: "a",
    tabId: null,
    state: "turn_complete",
    unread: true,
    at: 1,
    ...patch,
  }) as AttentionRow

test("Handle in the inbox hides the row before the reply and brings it back with the reason when refused", async () => {
  const rows = [attentionRow({ episodeKey: "e1", at: 1 }), attentionRow({ episodeKey: "e2", at: 2 })]
  const { model, sent } = await harness([{ id: "a" }], rows)
  const going = updateEpisode(model, model.tasks.get()?.attention[0] as AttentionRow, "handle")
  expect(model.tasks.get()?.attention.map((row) => row.episodeKey)).toEqual(["e2"])
  sent("attention.update")[0]?.reject(new Error("refused"))
  await going
  expect(model.tasks.get()?.attention.map((row) => row.episodeKey)).toEqual(["e1", "e2"])
  expect(said().join()).toContain("refused")
})

test("Later moves an inbox row before the reply and puts it back when refused", async () => {
  const { model, sent } = await harness([{ id: "a" }], [attentionRow()])
  const going = updateEpisode(model, model.tasks.get()?.attention[0] as AttentionRow, "later")
  expect(model.tasks.get()?.attention[0]?.later).toBe(true)
  sent("attention.update")[0]?.reject(new Error("no later"))
  await going
  expect(model.tasks.get()?.attention[0]?.later).toBeUndefined()
  expect(said().join()).toContain("no later")
})

test("Restore un-laters an inbox row before the reply and puts it back when refused", async () => {
  const { model, sent } = await harness([{ id: "a" }], [attentionRow({ later: true })])
  const going = updateEpisode(model, model.tasks.get()?.attention[0] as AttentionRow, "restore")
  expect(model.tasks.get()?.attention[0]?.later).toBe(false)
  sent("attention.update")[0]?.reject(new Error("no restore"))
  await going
  expect(model.tasks.get()?.attention[0]?.later).toBe(true)
})

test("a gate row in the inbox is matched by its gate id", async () => {
  const rows = [
    attentionRow({ episodeKey: "e1", gateId: "g-1", state: "decision_needed", at: 1 }),
    attentionRow({ episodeKey: "e2", gateId: "g-2", state: "decision_needed", at: 2 }),
  ]
  const { model, sent } = await harness([{ id: "a" }], rows)
  const going = updateEpisode(model, model.tasks.get()?.attention[0] as AttentionRow, "read")
  expect(model.tasks.get()?.attention.map((row) => row.unread)).toEqual([false, true])
  sent("attention.update")[0]?.resolve({ updated: true })
  await going
})
