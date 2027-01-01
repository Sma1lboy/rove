import { afterEach, expect, spyOn, test } from "bun:test"
import { BridgeClient, BridgeRequestError } from "../src/bridge.ts"

const names = ["window", "document", "localStorage", "sessionStorage"] as const
const real = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const)
const box = () => {
  const map = new Map<string, string>()
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  }
}
const install = (name: string, value: unknown) =>
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })
const open = () => {
  install("sessionStorage", box())
  install("localStorage", box())
  install("document", { visibilityState: "visible", addEventListener() {} })
  install("window", { setTimeout: () => 0, clearTimeout() {}, location: { search: "" } })
}
open()
afterEach(() => {
  starts.set({})
  for (const [name, was] of real)
    was ? Object.defineProperty(globalThis, name, was) : Reflect.deleteProperty(globalThis, name)
})

const { AppModel } = await import("../src/model.ts")
const { startRows } = await import("../src/new-session/start/start-rows.ts")
const { arriveStart, beginStart, failStart, settleStart, startAgain } = await import(
  "../src/new-session/start/start-session.ts"
)
const { asStart, starts } = await import("../src/new-session/start/starting.ts")
const { openingWords } = await import("../src/new-session/opening-session.ts")
const { draftKey, getDraft, setDraft } = await import("../src/terminal/composer/term-drafts.ts")

const WORDS = "Fix the import"
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

async function begun(again?: () => Promise<void>) {
  open()
  const client = new BridgeClient("ws://test", "test")
  const sent: { op: string; args: Record<string, unknown> }[] = []
  let refuse: Error | null = null
  spyOn(client as unknown as { write: BridgeClient["request"] }, "write").mockImplementation(
    async (op: string, args: Record<string, unknown> = {}) => {
      sent.push({ op, args })
      if (refuse && op === "tab.new") throw refuse
      return (op === "task.tabs" ? { tabs: await tabs() } : {}) as never
    },
  )
  const handlers = new Map<string, (data: unknown) => void>()
  spyOn(client, "on").mockImplementation((event, run) => {
    handlers.set(event, run)
    return () => {}
  })
  let tabs = () => [] as object[]
  const model = new AppModel(client, { cacheBoot: false })
  const serve = (ids: readonly string[]) =>
    handlers.get("tasks")?.({ tasks: ids.map((id) => ({ id, title: id })), attention: [] })
  serve(["A"])
  const [row] = startRows({
    engines: [{ id: "claude", name: "Claude", protocol: "claude" }],
    repo: "/r",
    kind: "task",
    words: WORDS,
    after: [],
  })
  if (!row) throw new Error("no row")
  beginStart(model, { row, words: WORDS, at: Date.now(), back: {} }, again)
  model.select(row.id)
  return {
    model,
    id: row.id,
    sent,
    serve,
    ops: () =>
      sent
        .filter(({ op, args }) => args.taskId === row.id && op !== "ui.viewing")
        .map(({ op, args }) => (op === "tab.send" ? args.prompt : op)),
    tabs: (next: () => object[]) => {
      tabs = next
    },
    refuses: (err: Error | null) => {
      refuse = err
    },
  }
}

test("a session is listed and open from the press, and the one Rove made takes its place under the same id", async () => {
  const { model, id, serve } = await begun()
  const ids = () => model.tasks.get()?.tasks.map((task) => task.id)
  expect(ids()).toEqual(["A", id])
  expect(model.selection.get()).toEqual({ taskId: id, tabId: "tab-1" })
  serve(["A"])
  expect(ids()).toEqual(["A", id])
  serve(["A", id])
  settleStart(model, id)
  expect(ids()).toEqual(["A", id])
  expect(model.tasks.get()?.tasks.at(-1)?.title).toBe(id)
  serve(["A"])
  expect(ids()).toEqual(["A"])
})

test("nothing is asked about a session before it has a tab, and messages wait for the first one, in order", async () => {
  const { model, id, ops, tabs, serve } = await begun()
  void model.client.request("output.read", { taskId: id })
  void model.client.request("tab.send", { taskId: id, prompt: "one" })
  void model.client.request("tab.send", { taskId: id, prompt: "two" })
  void asStart(() => model.client.request("tab.new", { taskId: id }))
  await flush()
  expect(ops()).toEqual(["tab.new"])
  serve(["A", id])
  tabs(() => [{ id: "tab-1", kind: "engine", alive: true }])
  await model.refreshTabsNow(id)
  await flush()
  expect(ops()).toEqual(["tab.new", "task.tabs", "output.read"])
  settleStart(model, id)
  await flush()
  expect(ops().filter((op) => op === "one" || op === "two")).toEqual(["one", "two"])
})

test("a start that fails keeps its session, its words and the reason, and trying again clears the reason", async () => {
  let tries = 0
  const { model, id } = await begun(async () => void tries++)
  await failStart(model, id, new Error("No space left"))
  expect(starts.get()[id]).toMatchObject({ words: WORDS, error: "No space left" })
  expect(model.tasks.get()?.tasks.map((task) => task.id)).toContain(id)
  await startAgain(model, id)
  expect(tries).toBe(1)
  expect(starts.get()[id]?.error).toBeUndefined()
  expect(openingWords.get()[id]).toBe(WORDS)
})

test("a session that was made but got no agent is tried again in place, not made a second time", async () => {
  const { model, id, serve, sent, refuses, tabs } = await begun(async () => {
    throw new Error("made twice")
  })
  serve(["A", id])
  await failStart(model, id, new BridgeRequestError("ENGINE_ADMISSION_BUSY", "Too many", { taskId: id }))
  refuses(new Error("still too many"))
  await startAgain(model, id)
  expect(starts.get()[id]?.error).toBe("still too many")
  refuses(null)
  tabs(() => [{ id: "tab-1", kind: "engine", alive: true, engineAlive: true }])
  await startAgain(model, id)
  expect(starts.get()[id]).toBeUndefined()
  expect(sent.filter(({ op }) => op === "tab.new").at(-1)?.args).toMatchObject({ taskId: id, prompt: WORDS })
})

test("while the worktree's setup still runs in its tab the start is not over: words and messages wait for the agent", async () => {
  const { model, id, serve, ops, tabs } = await begun()
  const engine = { id: "tab-1", kind: "engine", alive: true, engineAlive: false }
  serve(["A", id])
  tabs(() => [engine])
  await arriveStart(model, id)
  void model.client.request("tab.send", { taskId: id, prompt: "one" })
  await flush()
  expect(starts.get()[id]?.words).toBe(WORDS)
  expect(ops()).not.toContain("one")
  tabs(() => [{ ...engine, engineAlive: true }])
  await model.refreshTabsNow(id)
  await flush()
  expect(starts.get()[id]).toBeUndefined()
  expect(ops()).toContain("one")
})

test("an older Rove that picks its own id: the open chat moves over with what was typed", async () => {
  const { model, id, serve } = await begun()
  setDraft(draftKey(id, "tab-1"), "and a test")
  settleStart(model, id, "OWN")
  expect(model.selection.get().taskId).toBe(id)
  serve(["A", "OWN"])
  expect(model.selection.get().taskId).toBe("OWN")
  expect(model.tasks.get()?.tasks.map((task) => task.id)).toEqual(["A", "OWN"])
  expect(getDraft(draftKey("OWN", "tab-1"))).toBe("and a test")
  expect(openingWords.get().OWN).toBe(WORDS)
})

test("tab reads that overlap on a slow link still end the start, and an older reply never replaces a newer one", async () => {
  const { model, id, serve, tabs } = await begun()
  serve(["A", id])
  const engine = { id: "tab-1", kind: "engine", alive: true }
  const replies: ((rows: object[]) => void)[] = []
  tabs(() => new Promise<object[]>((done) => replies.push(done)) as never)
  const reads = [model.refreshTabsNow(id), model.refreshTabsNow(id), model.refreshTabsNow(id)]
  await flush()
  replies[1]?.([{ ...engine, engineAlive: true }])
  await reads[1]
  expect(model.tabs.get()[id]?.[0]?.engineAlive).toBe(true)
  replies[0]?.([{ ...engine, engineAlive: false }])
  await reads[0]
  expect(model.tabs.get()[id]?.[0]?.engineAlive).toBe(true)
  replies[2]?.([{ ...engine, engineAlive: true }])
  await reads[2]
})
