import { afterEach, expect, mock, spyOn, test } from "bun:test"

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  writable: true,
  value: { getItem: () => null, setItem() {}, removeItem() {} },
})
const { BridgeClient } = await import("../src/bridge.ts")
const { AppModel } = await import("../src/model.ts")

const hadSession = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage")
const hadWindow = Object.getOwnPropertyDescriptor(globalThis, "window")
afterEach(() => {
  mock.restore()
  if (hadWindow) Object.defineProperty(globalThis, "window", hadWindow)
  else Reflect.deleteProperty(globalThis, "window")
  if (hadSession) Object.defineProperty(globalThis, "sessionStorage", hadSession)
  else Reflect.deleteProperty(globalThis, "sessionStorage")
})
const flush = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

function modelHarness() {
  const timers: Array<() => void> = []
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, writable: true, value: undefined })
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    writable: true,
    value: {
      setTimeout(fn: () => void) {
        timers.push(fn)
        return timers.length
      },
    },
  })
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
  const handlers = new Map<string, (data: unknown) => void>()
  spyOn(client, "on").mockImplementation((event, callback) => {
    handlers.set(event, callback)
    return () => {}
  })
  const push = (event: string, data: unknown) => handlers.get(event)?.(data)
  return { model: new AppModel(client), calls, timers, push }
}

test("an archived row leaves when clicked, stays gone through a push read before the daemon applied it, and returns if refused", async () => {
  const { archiveEdit } = await import("../src/lib/optimistic.ts")
  const { model, calls, push } = modelHarness()
  const served = { tasks: [{ id: "A" }, { id: "B", parentTaskId: "A" }, { id: "C" }], attention: [] }
  calls[0].resolve(served)
  await flush()
  const ids = () => model.tasks.get()?.tasks.map((task) => task.id)

  let settle: { resolve: () => void; reject: (err: Error) => void } = { resolve() {}, reject() {} }
  const request = () =>
    new Promise<void>((resolve, reject) => {
      settle = { resolve, reject }
    })
  const done = model.optimistic(archiveEdit("A", true), request)
  expect(ids()).toEqual(["C"])
  expect(model.tasks.get()?.archived?.map((task) => task.id)).toEqual(["A", "B"])
  push("tasks", served)
  expect(ids()).toEqual(["C"])
  settle.resolve()
  await done
  expect(ids()).toEqual(["C"])
  push("tasks", { tasks: [{ id: "C" }, { id: "D" }], attention: [] })
  expect(ids()).toEqual(["C", "D"])

  const refused = model.optimistic(archiveEdit("C", true), request)
  expect(ids()).toEqual(["D"])
  settle.reject(new Error("TASK_BUSY"))
  await expect(refused).rejects.toThrow("TASK_BUSY")
  expect(ids()).toEqual(["C", "D"])
})

test("a done archive stays hidden through pushes that still list the row, as another machine's list arrives late", async () => {
  const { archiveEdit } = await import("../src/lib/optimistic.ts")
  const { model, calls, push } = modelHarness()
  const stale = { tasks: [{ id: "far", machine: { id: "win", label: "win" } }, { id: "C" }], attention: [] }
  calls[0].resolve(stale)
  await flush()
  const shown = () => [...(model.tasks.get()?.tasks ?? []), ...model.remote.get()].map((task) => task.id)

  await model.optimistic(archiveEdit("far", true), async () => {})
  push("tasks", stale)
  push("tasks", stale)
  expect(shown()).toEqual(["C"])
  push("tasks", { tasks: [{ id: "C" }], attention: [] })
  push("tasks", stale)
  expect(shown()).toEqual(["C", "far"])
})

test("archiving a row alone leaves its children listed, one level up", async () => {
  const { archiveEdit } = await import("../src/lib/optimistic.ts")
  const edited = archiveEdit(
    "A",
    true,
    true,
  )({ tasks: [{ id: "A" }, { id: "B", parentTaskId: "A" }], attention: [] } as never)
  expect(edited.tasks.map((task) => [task.id, task.parentTaskId])).toEqual([["B", undefined]])
  expect(edited.archived?.map((task) => task.id)).toEqual(["A"])
})

test("undoing an archive lists only the rows it took, not a child archived earlier", async () => {
  const { archiveEdit } = await import("../src/lib/optimistic.ts")
  const archived = [{ id: "A" }, { id: "B", parentTaskId: "A" }, { id: "old", parentTaskId: "A" }]
  const edited = archiveEdit("A", false, false, ["A", "B"])({ tasks: [], archived, attention: [] } as never)
  expect(edited.tasks.map((task) => task.id)).toEqual(["A", "B"])
  expect(edited.archived?.map((task) => task.id)).toEqual(["old"])
})

test("undoing an archive that kept the children puts them back under their parent", async () => {
  const { archiveEdit } = await import("../src/lib/optimistic.ts")
  const payload = { tasks: [{ id: "B" }, { id: "C" }], archived: [{ id: "A" }], attention: [] } as never
  const edited = archiveEdit("A", false, false, ["A"], ["B"])(payload)
  expect(edited.tasks.map((task) => [task.id, task.parentTaskId])).toEqual([
    ["B", "A"],
    ["C", undefined],
    ["A", undefined],
  ])
})

test("a closed tab leaves the strip on the click, and comes back if the close was refused", async () => {
  const { model, calls, timers } = modelHarness()
  calls[0].resolve({ tasks: [{ id: "A" }], attention: [] })
  await flush()
  timers.shift()?.()
  calls.find((call) => call.op === "task.tabs")?.resolve({ tabs: [{ id: "t1" }, { id: "t2" }] })
  await flush()
  const ids = () => model.tabs.get().A?.map((tab) => tab.id)
  expect(ids()).toEqual(["t1", "t2"])

  const closing = model.closeTab("A", "t2")
  expect(ids()).toEqual(["t1"])
  calls.find((call) => call.op === "tab.close")?.reject(new Error("refused"))
  await flush()
  calls
    .filter((call) => call.op === "task.tabs")
    .at(-1)
    ?.resolve({ tabs: [{ id: "t1" }, { id: "t2" }] })
  await expect(closing).rejects.toThrow("refused")
  expect(ids()).toEqual(["t1", "t2"])
})

test("a patch changes the rows it names; one that starts from another revision asks for the list again", async () => {
  const { model, calls, push } = modelHarness()
  expect(calls[0].args).toEqual({ patches: true, archived: "later", builtinMods: true })
  calls[0].resolve({
    rev: 4,
    tasks: [
      { id: "A", title: "a" },
      { id: "B", title: "b" },
    ],
    attention: [],
  })
  await flush()

  push("tasks.patch", { from: 4, rev: 5, tasks: { upsert: [{ id: "B", title: "renamed" }], remove: [] } })
  expect(model.tasks.get()?.tasks).toEqual([
    { id: "A", title: "a" },
    { id: "B", title: "renamed" },
  ] as never)

  push("tasks.patch", { from: 6, rev: 7, tasks: { upsert: [], remove: ["A"] } })
  expect(model.tasks.get()?.tasks.map((task) => task.id)).toEqual(["A", "B"])
  const again = calls.filter((call) => call.op === "tasks.subscribe")
  expect(again).toHaveLength(2)
  again[1].resolve({ rev: 7, tasks: [{ id: "B", title: "renamed" }], attention: [] })
  await flush()
  expect(model.tasks.get()?.tasks.map((task) => task.id)).toEqual(["B"])
})

test("a rename confirmed while the list is on its way does not show the old title when that list lands", async () => {
  const { model, calls, push } = modelHarness()
  const list = (rev: number, title: string) => ({ rev, tasks: [{ id: "A", title }], attention: [] })
  calls[0].resolve(list(1, "old"))
  await flush()
  const titles: (string | undefined)[] = []
  model.tasks.subscribe(() => titles.push(model.tasks.get()?.tasks[0]?.title))

  push("tasks.patch", { from: 3, rev: 4 })
  const renamed = model.act("task.rename", { taskId: "A", title: "new" })
  calls.find((call) => call.op === "task.rename")?.resolve({})
  await renamed
  calls
    .filter((call) => call.op === "tasks.subscribe")
    .at(-1)
    ?.resolve(list(4, "old"))
  await flush()
  push("tasks", list(5, "new"))
  expect(new Set(titles)).toEqual(new Set(["new"]))
  push("tasks", list(6, "renamed elsewhere"))
  expect(titles.at(-1)).toBe("renamed elsewhere")
})

test("archived rows that could not be read are read again, and are not taken for none", async () => {
  const { archivedUnread } = await import("../src/sessions/sessions-data.ts")
  const { model, calls, timers } = modelHarness()
  const reads = () => calls.filter((call) => call.op === "tasks.archived")
  calls[0].resolve({ rev: 1, archivedKey: "k1", tasks: [], attention: [] })
  await flush()
  timers.length = 0
  reads()[0]?.reject(new Error("no answer"))
  await flush()
  expect(archivedUnread(model.tasks.get())).toBe(true)
  timers.shift()?.()
  await flush()
  expect(reads()).toHaveLength(2)
  reads()[1]?.resolve({ archivedKey: "k1", archived: [] })
  await flush()
  expect(archivedUnread(model.tasks.get())).toBe(false)
  expect(timers).toHaveLength(0)
})

test("archived rows arrive after the live ones, survive a patch that lands in between, and are not read again on reconnect", async () => {
  const { model, calls, push } = modelHarness()
  const reads = () => calls.filter((call) => call.op === "tasks.archived")
  calls[0].resolve({ rev: 1, archivedKey: "k1", tasks: [{ id: "L" }], attention: [] })
  await flush()
  expect(model.tasks.get()?.tasks.map((task) => task.id)).toEqual(["L"])
  expect(reads()).toHaveLength(1)

  const archived = { upsert: [{ id: "B" }], remove: [], order: ["A", "B"] }
  push("tasks.patch", { from: 1, rev: 2, archived, archivedKey: "k2" })
  reads()[0]?.resolve({ archivedKey: "k1", archived: [{ id: "A" }] })
  await flush()
  expect(reads()).toHaveLength(2)
  reads()[1]?.resolve({ archivedKey: "k2", archived: [{ id: "A" }, { id: "B" }] })
  await flush()
  expect(model.tasks.get()?.archived?.map((task) => task.id)).toEqual(["A", "B"])

  push("tasks.patch", { from: 99, rev: 100 })
  calls
    .filter((call) => call.op === "tasks.subscribe")[1]
    ?.resolve({ rev: 100, archivedKey: "k2", tasks: [{ id: "L" }], attention: [] })
  await flush()
  expect(model.tasks.get()?.archived?.map((task) => task.id)).toEqual(["A", "B"])
  expect(reads()).toHaveLength(2)
})

test("an open archived session is not drawn as missing while its row is on the way", async () => {
  const { model, calls } = modelHarness()
  model.selection.set({ taskId: "A", tabId: null })
  calls[0].resolve({ rev: 1, archivedKey: "k1", tasks: [{ id: "L" }], attention: [] })
  await flush()
  expect(model.tasks.get()).toBeNull()
  calls.find((call) => call.op === "tasks.archived")?.resolve({ archivedKey: "k1", archived: [{ id: "A" }] })
  await flush()
  expect(model.tasks.get()?.archived?.map((task) => task.id)).toEqual(["A"])
})

test("archiving or deleting a project's first row keeps the project in place before the daemon answers", async () => {
  const { archiveEdit, taskEdit } = await import("../src/lib/optimistic.ts")
  const { groupByProject } = await import("../src/rail/rail.ts")
  const row = (id: string, repo: string, order: number) => ({ id, repo, kind: "dir", rank: order, order }) as never
  const payload = {
    tasks: [row("a1", "/a", 0), row("b", "/b", 1), row("a2", "/a", 2), row("a3", "/a", 3)],
    attention: [],
  }
  const projects = (edited: { tasks: readonly never[] }) => groupByProject(edited.tasks).map((group) => group.repo)
  const archived = archiveEdit("a1", true)(payload as never)
  expect(projects(archived as never)).toEqual(["/a", "/b"])
  expect(groupByProject(archived.tasks)[0]?.tasks.map((task) => task.id)).toEqual(["a2", "a3"])
  expect(projects(taskEdit("task.delete", { taskId: "a1" })?.(payload as never) as never)).toEqual(["/a", "/b"])
})

test("isOpen treats pendingSelect and markOpening tasks as open when tasks notifies subscribers", async () => {
  const { model, calls, push } = modelHarness()
  calls[0].resolve({ rev: 1, tasks: [{ id: "old" }], attention: [] })
  await flush()

  const starting: boolean[] = []
  const stop = model.opening.subscribe(() => starting.push(model.opening.get().has("new-1")))
  const release = model.markOpening("new-1")
  expect(model.isOpen("new-1")).toBe(true)
  release()
  stop()
  expect(model.isOpen("new-1")).toBe(false)
  expect(starting).toEqual([true, false])

  model.selectWhenListed("new-1")
  let openDuringTasksPush = false
  const off = model.tasks.subscribe(() => {
    openDuringTasksPush = model.isOpen("new-1")
  })
  push("tasks", { rev: 2, tasks: [{ id: "old" }, { id: "new-1" }], attention: [] })
  off()
  expect(openDuringTasksPush).toBe(true)
  model.setTaskShown(false)
  expect(model.isOpen("new-1")).toBe(false)
  model.setTaskShown(true)
  Object.defineProperty(globalThis, "document", { configurable: true, value: { visibilityState: "hidden" } })
  try {
    expect(model.isOpen("new-1")).toBe(false)
  } finally {
    Reflect.deleteProperty(globalThis, "document")
  }
  expect(model.selection.get().taskId).toBe("new-1")
})

test("a tapped notification opens a session on another computer that is already listed", async () => {
  const { model, calls } = modelHarness()
  calls[0].resolve({ rev: 1, tasks: [{ id: "far-1", machine: { id: "mac", label: "mac" } }], attention: [] })
  await flush()
  model.selectWhenListed("far-1")
  expect(model.selection.get().taskId).toBe("far-1")
  model.select("other")
  expect(model.isOpen("far-1")).toBe(false)
})
