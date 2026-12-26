import { afterAll, afterEach, expect, mock, spyOn, test } from "bun:test"
import * as addonFit from "@xterm/addon-fit"
import * as addonUnicode11 from "@xterm/addon-unicode11"
import * as addonWebgl from "@xterm/addon-webgl"
import * as xterm from "@xterm/xterm"
import { BridgeClient, BridgeRequestError } from "../src/bridge.ts"
import * as i18n from "../src/i18n/index.ts"
import { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"

class Renderer {
  cols = 80
  rows = 24
  unicode = { activeVersion: "" }
  loadAddon() {}
  open() {}
  focus() {}
  refresh() {}
  dispose() {}
  reset() {}
  write() {}
  textarea = null
  attachCustomKeyEventHandler() {}
  registerLinkProvider() {
    return { dispose() {} }
  }
  onScroll() {
    return { dispose() {} }
  }
  onRender() {
    return { dispose() {} }
  }
  onWriteParsed() {
    return { dispose() {} }
  }
  onKey() {
    return { dispose() {} }
  }
  parser = {
    registerCsiHandler: () => ({ dispose() {} }),
    registerEscHandler: () => ({ dispose() {} }),
    registerOscHandler: () => ({ dispose() {} }),
  }
  options = {}
  onData() {
    return { dispose() {} }
  }
  onResize() {
    return { dispose() {} }
  }
}
class Addon {
  fit() {}
  onContextLoss() {}
  dispose() {}
}
const realXterm = { ...xterm }
const realAddonFit = { ...addonFit }
const realAddonUnicode11 = { ...addonUnicode11 }
const realAddonWebgl = { ...addonWebgl }
mock.module("@xterm/xterm", () => ({ Terminal: Renderer }))
mock.module("@xterm/addon-fit", () => ({ FitAddon: Addon }))
mock.module("@xterm/addon-unicode11", () => ({ Unicode11Addon: Addon }))
mock.module("@xterm/addon-webgl", () => ({ WebglAddon: Addon }))
const realI18n = { ...i18n }
mock.module("../src/i18n/index.ts", () => ({
  ...realI18n,
  t: (key: string) => key,
  tFrom: (_catalogs: unknown, key: string) => key,
  useLocale() {},
  locale: createStore("en"),
}))
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  writable: true,
  value: { getItem: () => null, setItem() {} },
})
const { mountTerminal } = await import("../src/terminal/xterm/term-mount.ts")

const globals = ["window", "localStorage", "sessionStorage", "ResizeObserver", "document"] as const
const originals = globals.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const)
afterEach(() => {
  mock.restore()
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else Reflect.deleteProperty(globalThis, key)
  }
})
afterAll(() => {
  mock.module("../src/i18n/index.ts", () => realI18n)
  mock.module("@xterm/xterm", () => realXterm)
  mock.module("@xterm/addon-fit", () => realAddonFit)
  mock.module("@xterm/addon-unicode11", () => realAddonUnicode11)
  mock.module("@xterm/addon-webgl", () => realAddonWebgl)
})
function install(key: string, value: unknown) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}
function protocol() {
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
  return { client, calls }
}
const flush = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

function modelHarness() {
  const timers: Array<() => void> = []
  install("window", {
    setTimeout(fn: () => void) {
      timers.push(fn)
      return timers.length
    },
  })
  install("sessionStorage", undefined)
  install("localStorage", {
    getItem() {
      return null
    },
    setItem() {},
  })
  const { client, calls } = protocol()
  const handlers = new Map<string, (data: unknown) => void>()
  spyOn(client, "on").mockImplementation((event, callback) => {
    handlers.set(event, callback)
    return () => {}
  })
  const push = (event: string, data: unknown) => handlers.get(event)?.(data)
  return { model: new AppModel(client), calls, timers, push }
}

test("a task arriving during the tab debounce gets its live tab without another snapshot", async () => {
  const { model, calls, timers, push } = modelHarness()
  calls[0].resolve({ tasks: [{ id: "A" }], attention: [] })
  await flush()
  push("tasks", { tasks: [{ id: "A" }, { id: "B" }], attention: [] })
  model.select("B")
  expect(timers).toHaveLength(1)
  timers.shift()?.()
  const reads = calls.filter((call) => call.op === "task.tabs")
  expect(reads.map((call) => call.args.taskId)).toEqual(["B", "A"])
  reads[0].resolve({ tabs: [{ id: "B-tab", alive: true }] })
  await flush()
  expect(model.selection.get()).toEqual({ taskId: "B", tabId: "B-tab" })
  expect(timers).toHaveLength(0)
})

test("switching quickly through new sessions reads the first at once and the rest together, each once", async () => {
  const { model, calls, timers } = modelHarness()
  calls[0].resolve({ tasks: ["A", "B", "C", "D"].map((id) => ({ id })), attention: [] })
  await flush()
  for (const id of ["B", "C", "B", "D"]) model.select(id)
  while (timers.length > 0) timers.shift()?.()
  const asked = calls.flatMap(({ op, args }) =>
    op === "task.tabs" ? [args.taskId] : op === "tasks.tabs" ? (args.taskIds as string[]) : [],
  )
  expect(asked[0]).toBe("B")
  expect([...asked].sort()).toEqual(["A", "B", "C", "D"])
  expect(calls.filter(({ op }) => op === "task.tabs" || op === "tasks.tabs")).toHaveLength(3)
})

test("multi-task tab refresh falls back to task.tabs on older bridges without tasks.tabs", async () => {
  const { model, calls, timers, push } = modelHarness()
  calls[0].resolve({ tasks: [{ id: "A" }, { id: "B" }], attention: [] })
  await flush()
  timers.shift()?.()
  const batch = calls.find((call) => call.op === "tasks.tabs")
  expect(batch?.args.taskIds).toEqual(["A", "B"])
  batch?.reject(new BridgeRequestError("UNKNOWN_OP", "unknown op: tasks.tabs"))
  await flush()
  const single = calls.filter((call) => call.op === "task.tabs")
  expect(single.map((call) => call.args.taskId)).toEqual(["A", "B"])
  for (const call of single) call.resolve({ tabs: [{ id: `${call.args.taskId}-tab`, alive: true }] })
  await flush()
  expect(model.tabs.get().A?.map((tab) => tab.id)).toEqual(["A-tab"])
  expect(model.tabs.get().B?.map((tab) => tab.id)).toEqual(["B-tab"])

  const before = calls.length
  push("tabs", { taskIds: ["A", "B"] })
  timers.shift()?.()
  expect(calls.slice(before).filter((call) => call.op === "tasks.tabs")).toHaveLength(0)
  expect(
    calls
      .slice(before)
      .filter((call) => call.op === "task.tabs")
      .map((call) => call.args.taskId),
  ).toEqual(["A", "B"])
})

test("a tab read that resolves after a newer one of the same task changes neither tabs nor selection", async () => {
  const { model, calls, timers, push } = modelHarness()
  calls[0].resolve({ tasks: [{ id: "A" }], attention: [] })
  await flush()
  timers.shift()?.()
  const first = calls.filter((call) => call.op === "task.tabs")
  push("tabs", { taskIds: ["A"] })
  timers.shift()?.()
  const second = calls.filter((call) => call.op === "task.tabs" && !first.includes(call))
  expect(second).toHaveLength(1)
  second[0].resolve({ tabs: [{ id: "new", alive: true }] })
  await flush()
  model.select("A", "new")
  first[0].resolve({ tabs: [{ id: "old", alive: true }] })
  await flush()
  expect(model.tabs.get().A?.map((tab) => tab.id)).toEqual(["new"])
  expect(model.selection.get()).toEqual({ taskId: "A", tabId: "new" })
})

test("a tab-only change with an unchanged task list still updates the tabs", async () => {
  const { model, calls, timers, push } = modelHarness()
  calls[0].resolve({ tasks: [{ id: "A" }], attention: [] })
  await flush()
  timers.shift()?.()
  calls.find((call) => call.op === "task.tabs")?.resolve({ tabs: [{ id: "tab-1", title: "old", alive: true }] })
  await flush()
  const before = calls.length
  push("tabs", { taskIds: ["A"] })
  timers.shift()?.()
  const sweep = calls.slice(before).filter((call) => call.op === "task.tabs")
  expect(sweep).toHaveLength(1)
  sweep[0].resolve({
    tabs: [
      { id: "tab-1", title: "renamed", alive: true },
      { id: "tab-2", title: null, alive: true },
    ],
  })
  await flush()
  expect(model.tabs.get().A?.map((tab) => [tab.id, tab.title])).toEqual([
    ["tab-1", "renamed"],
    ["tab-2", null],
  ])
})

test("selecting a task with no worktree materializes it once, then selects it", async () => {
  const { model, calls } = modelHarness()
  calls[0].resolve({ tasks: [{ id: "A" }, { id: "B", noWorktree: true }], attention: [] })
  await flush()
  model.select("A")
  model.select("B")
  model.select("B")
  const ensures = calls.filter((call) => call.op === "task.ensureWorktree")
  expect(model.preparing.get()).toBe("B")
  expect(ensures.map((call) => call.args.taskId)).toEqual(["B"])
  expect(model.selection.get().taskId).toBe("A")
  ensures[0].resolve({ worktreePath: "/wt/B" })
  await flush()
  expect(model.preparing.get()).toBeNull()
  expect(model.selection.get().taskId).toBe("B")
  model.select("B")
  expect(calls.filter((call) => call.op === "task.ensureWorktree")).toHaveLength(1)
})

test("a failed worktree materialization leaves the selection where it was", async () => {
  const { model, calls } = modelHarness()
  calls[0].resolve({ tasks: [{ id: "A" }, { id: "B", noWorktree: true }], attention: [] })
  await flush()
  model.select("A")
  model.select("B")
  calls.find((call) => call.op === "task.ensureWorktree")?.reject(new Error("repo is gone"))
  await flush()
  expect(model.selection.get().taskId).toBe("A")
})

test("switching away while a worktree is materializing keeps the newer selection", async () => {
  const { model, calls } = modelHarness()
  calls[0].resolve({ tasks: [{ id: "A" }, { id: "B", noWorktree: true }], attention: [] })
  await flush()
  model.select("A")
  model.select("B")
  model.select("A")
  calls.find((call) => call.op === "task.ensureWorktree")?.resolve({ worktreePath: "/wt/B" })
  await flush()
  expect(model.selection.get().taskId).toBe("A")
  model.select("B")
  expect(model.selection.get().taskId).toBe("B")
  expect(calls.filter((call) => call.op === "task.ensureWorktree")).toHaveLength(1)
})

test("two materializations resolving out of order leave the last click selected", async () => {
  const { model, calls } = modelHarness()
  calls[0].resolve({
    tasks: [{ id: "A" }, { id: "B", noWorktree: true }, { id: "C", noWorktree: true }],
    attention: [],
  })
  await flush()
  model.select("A")
  model.select("B")
  model.select("C")
  const ensure = (id: string) => calls.find((call) => call.op === "task.ensureWorktree" && call.args.taskId === id)
  expect(model.preparing.get()).toBe("C")
  ensure("C")?.resolve({ worktreePath: "/wt/C" })
  await flush()
  expect(model.selection.get().taskId).toBe("C")
  ensure("B")?.resolve({ worktreePath: "/wt/B" })
  await flush()
  expect(model.selection.get().taskId).toBe("C")
  expect(model.tasks.get()?.tasks.filter((task) => task.noWorktree)).toEqual([])
})

test("a task removed while its worktree materializes is not selected", async () => {
  const { model, calls, push } = modelHarness()
  calls[0].resolve({ tasks: [{ id: "A" }, { id: "B", noWorktree: true }], attention: [] })
  await flush()
  model.select("A")
  model.select("B")
  push("tasks", { tasks: [{ id: "A" }], attention: [] })
  calls.find((call) => call.op === "task.ensureWorktree")?.resolve({ worktreePath: "/wt/B" })
  await flush()
  expect(model.selection.get().taskId).toBe("A")
})

test("the page reports what it shows to the daemon, and nothing once hidden", async () => {
  let onVisibility = () => {}
  const page = {
    visibilityState: "visible",
    addEventListener(_: string, fn: () => void) {
      onVisibility = fn
    },
  }
  install("document", page)
  const { model, calls, timers } = modelHarness()
  calls[0].resolve({ tasks: [{ id: "A" }], attention: [] })
  await flush()
  timers.shift()?.()
  calls.find((call) => call.op === "task.tabs")?.resolve({ tabs: [{ id: "tab-1", alive: true }] })
  await flush()
  const viewing = () => calls.filter((call) => call.op === "ui.viewing").map((call) => call.args)
  expect(viewing()).toEqual([{ taskId: null, attended: true }])
  model.select("A")
  model.select("A", "tab-1")
  const shown = { taskId: "A", tabId: "tab-1", attended: true }
  page.visibilityState = "hidden"
  onVisibility()
  page.visibilityState = "visible"
  onVisibility()
  expect(viewing()).toEqual([expect.anything(), shown, { taskId: null, attended: false }, shown])
})

function terminals(size = { clientWidth: 600, clientHeight: 400 }) {
  const events = { addEventListener() {}, removeEventListener() {} }
  const page = Object.assign(new EventTarget(), { fonts: events, activeElement: null, visibilityState: "visible" })
  install("document", page)
  const browser = Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false, ...events }) })
  install("window", browser)
  const observed: (() => void)[] = []
  install(
    "ResizeObserver",
    class {
      constructor(fn: () => void) {
        observed.push(fn)
      }
      observe() {}
      disconnect() {}
    },
  )
  const { client, calls } = protocol()
  const el = { addEventListener() {}, removeEventListener() {}, style: {}, ...size } as unknown as HTMLElement
  const mount = (tab: string) =>
    mountTerminal({
      client,
      el,
      taskId: "task",
      tabId: tab,
      setNotice() {},
      onScrolled() {},
      onFocusChange() {},
      onExit() {},
      copyText: async () => true,
      pasteImage: async () => {},
      focusOnMount: () => false,
    }).dispose
  const resolve = async (index: number) => {
    const call = calls.filter((call) => call.op === "term.attach")[index]
    call.resolve({ stream: `task::${call.args.tabId}`, alive: true, replay: "" })
    await flush()
  }
  const detached = () => calls.filter((call) => call.op === "term.detach").map((call) => call.args.stream)
  const attaches = () => calls.filter((call) => call.op === "term.attach").length
  const laidOut = () => {
    Object.assign(el, { clientWidth: 600, clientHeight: 400 })
    for (const fn of observed) fn()
  }
  return { mount, resolve, detached, attaches, laidOut, page, browser, calls }
}

test.each(["focus", "visibilitychange"])("%s restores the PTY size without a local resize or input", async (event) => {
  const { mount, resolve, page, browser, calls } = terminals()
  const dispose = mount("A")
  await resolve(0)
  const before = calls.length
  const target = event === "focus" ? browser : page
  page.visibilityState = "hidden"
  target.dispatchEvent(new Event(event))
  expect(calls).toHaveLength(before)
  page.visibilityState = "visible"
  target.dispatchEvent(new Event(event))
  dispose()
  target.dispatchEvent(new Event(event))
  expect(
    calls
      .slice(before)
      .filter((call) => call.op === "term.resize")
      .map((call) => call.args),
  ).toEqual([{ stream: "task::A", cols: 80, rows: 24 }])
})

test("a terminal mounted in a box not laid out yet attaches only once the box has a size", async () => {
  const t = terminals({ clientWidth: 0, clientHeight: 0 })
  t.mount("A")
  await flush()
  expect(t.attaches()).toBe(0)
  t.laidOut()
  await flush()
  expect(t.attaches()).toBe(1)
})

test("switching tabs releases an attachment that succeeds after unmount", async () => {
  const t = terminals()
  const first = t.mount("A")
  first()
  const second = t.mount("B")
  await t.resolve(0)
  expect(t.detached()).toEqual(["task::A"])
  await t.resolve(1)
  second()
  expect(t.detached()).toEqual(["task::A", "task::B"])
})

test.each([
  [0, 1],
  [1, 0],
])("late attachment leaves a newer owner of the same stream attached: %i then %i", async (one, two) => {
  const t = terminals()
  const first = t.mount("A")
  first()
  const second = t.mount("A")
  await t.resolve(one)
  await t.resolve(two)
  expect(t.detached()).toEqual([])
  second()
  expect(t.detached()).toEqual(["task::A"])
})

test("all views can close before either same-stream attachment replies", async () => {
  const t = terminals()
  const first = t.mount("A")
  first()
  const second = t.mount("A")
  second()
  await t.resolve(1)
  await t.resolve(0)
  expect(t.detached()).toEqual(["task::A", "task::A"])
})

test("a late reply is released even after the newer same-stream view has closed", async () => {
  const t = terminals()
  const first = t.mount("A")
  first()
  const second = t.mount("A")
  await t.resolve(1)
  second()
  await t.resolve(0)
  expect(t.detached()).toEqual(["task::A", "task::A"])
})

test("a tabs push naming one task reads only that task's tabs", async () => {
  const { calls, timers, push } = modelHarness()
  calls[0].resolve({ tasks: [{ id: "A" }, { id: "B" }], attention: [] })
  await flush()
  timers.shift()?.()
  for (const call of calls.filter((c) => c.op === "task.tabs")) call.resolve({ tabs: [] })
  await flush()
  const before = calls.length
  push("tabs", { taskIds: ["B"] })
  timers.shift()?.()
  const sweep = calls.slice(before).filter((call) => call.op === "task.tabs")
  expect(sweep.map((call) => call.args.taskId)).toEqual(["B"])
})

test("a tasks push re-reads tabs only for a task whose set of tabs changed", async () => {
  const { calls, timers, push } = modelHarness()
  const rows = (b: Record<string, unknown>) => ({
    tasks: [
      { id: "A", tabStatus: { "tab-1": {} } },
      { id: "B", tabStatus: b },
    ],
    attention: [],
  })
  calls[0].resolve(rows({ "tab-1": {} }))
  await flush()
  timers.shift()?.()
  const before = calls.length
  push("tasks", rows({ "tab-1": {} }))
  expect(timers).toHaveLength(0)
  push("tasks", rows({ "tab-1": {}, "tab-2": {} }))
  timers.shift()?.()
  const reads = calls.slice(before).filter((call) => call.op === "task.tabs")
  expect(reads.map((call) => call.args.taskId)).toEqual(["B"])
})

test("a tasks push re-reads tabs when an engine in a tab is found or exits, not on every turn", async () => {
  const { calls, timers, push } = modelHarness()
  const rows = (tab: Record<string, unknown>) => ({ tasks: [{ id: "A", tabStatus: { "tab-1": tab } }], attention: [] })
  calls[0].resolve(rows({ kind: "idle", alive: true, tracked: false }))
  await flush()
  timers.shift()?.()
  const reads = () => calls.filter((call) => call.op === "task.tabs").length
  push("tasks", rows({ kind: "busy", alive: true, tracked: false }))
  expect(timers).toHaveLength(0)
  const found = { kind: "idle", alive: true, tracked: true }
  for (const [n, tab] of [found, { ...found, alive: false }].entries()) {
    push("tasks", rows(tab))
    timers.shift()?.()
    expect(reads()).toBe(n + 2)
  }
})
