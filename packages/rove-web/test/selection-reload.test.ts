import { afterEach, expect, jest, spyOn, test } from "bun:test"

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  writable: true,
  value: { getItem: () => null, setItem() {}, removeItem() {} },
})
const { BridgeClient } = await import("../src/bridge.ts")
const { AppModel } = await import("../src/model.ts")

const hadWindow = Object.getOwnPropertyDescriptor(globalThis, "window")
afterEach(() => {
  jest.useRealTimers()
  if (hadWindow) Object.defineProperty(globalThis, "window", hadWindow)
  else Reflect.deleteProperty(globalThis, "window")
})

test("a selected session with no tabs is not re-selected when its tabs load, so an open page survives reload", async () => {
  Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: { setTimeout: () => 0 } })
  const client = new BridgeClient("ws://test", "test")
  client.conn.set({ state: "open", hello: null, failures: 0 })
  spyOn(client, "on").mockImplementation(() => () => {})
  spyOn(client, "request").mockImplementation(
    async (op: string) =>
      (op === "tasks" ? { tasks: [{ id: "bot" }], archived: [], attention: [] } : { tabs: [] }) as never,
  )
  const model = new AppModel(client)
  await new Promise((resolve) => setTimeout(resolve, 0))
  model.select("bot")
  let reselected = 0
  model.selection.subscribe(() => reselected++)
  await model.refreshTabsNow("bot")
  expect(model.selection.get()).toEqual({ taskId: "bot", tabId: null })
  expect(reselected).toBe(0)
})

test("a killed bot updater stops hiding the exit without another tabs push", async () => {
  jest.useFakeTimers()
  const client = new BridgeClient("ws://test", "test")
  const model = new AppModel(client, { cacheBoot: false })
  const tab = { id: "tab-1", kind: "engine", title: null, conversation: null, engineName: "Codex" }
  const updating = (remainingMs: number) => ({ ...tab, alive: null, engineAlive: null, updating: { remainingMs } })
  const stopped = { ...tab, alive: false, engineAlive: false, exit: { code: null, signal: "SIGKILL" } }
  const replies = [updating(20_000), updating(60_000), stopped]
  const tabReads: unknown[] = []
  spyOn(client, "request").mockImplementation(async (op: string, payload?: unknown) => {
    if (op !== "task.tabs") return {} as never
    tabReads.push(payload)
    return { tabs: [replies.shift()] } as never
  })
  await model.refreshTabsNow("bot")
  jest.advanceTimersByTime(10_000)
  await model.refreshTabsNow("bot")
  jest.advanceTimersByTime(59_999)
  expect(tabReads).toHaveLength(2)
  expect(model.tabs.get().bot?.[0]?.updating).toBeTruthy()
  const exited = Promise.withResolvers<void>()
  const stop = model.tabs.subscribe(() => {
    if (model.tabs.get().bot?.[0]?.exit) exited.resolve()
  })
  jest.advanceTimersByTime(1)
  expect(model.tabs.get().bot?.[0]?.updating).toBeUndefined()
  expect(tabReads).toEqual([{ taskId: "bot" }, { taskId: "bot" }, { taskId: "bot" }])
  await exited.promise
  stop()
  expect(model.tabs.get().bot).toEqual([stopped])
  jest.advanceTimersByTime(60_000)
  expect(tabReads).toHaveLength(3)
})
