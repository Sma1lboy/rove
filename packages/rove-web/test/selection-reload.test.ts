import { afterEach, expect, spyOn, test } from "bun:test"

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  writable: true,
  value: { getItem: () => null, setItem() {}, removeItem() {} },
})
const { BridgeClient } = await import("../src/bridge.ts")
const { AppModel } = await import("../src/model.ts")

const hadWindow = Object.getOwnPropertyDescriptor(globalThis, "window")
afterEach(() => {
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
