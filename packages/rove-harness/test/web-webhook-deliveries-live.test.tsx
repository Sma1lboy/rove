// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, test, vi } from "vitest"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { AppModel } from "rove-web/src/model.ts"
import { InboxConnector } from "rove-web/src/settings/settings-inbox-connector.tsx"

vi.hoisted(() => {
  for (const name of ["localStorage", "sessionStorage"]) {
    const values = new Map<string, string>()
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
        clear: () => values.clear(),
      },
    })
  }
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) as never
  Element.prototype.scrollIntoView = () => {}
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready: Promise.resolve() } })
})

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  vi.restoreAllMocks()
})

test("an open Webhooks page counts a delivery as it arrives, without redrawing the session list", async () => {
  const client = new BridgeClient("ws://test", "test")
  client.conn.set({ ...client.conn.get(), state: "open" })
  const heard = new Map<string, Set<(data: unknown) => void>>()
  vi.spyOn(client, "on").mockImplementation((event, fn) => {
    const fns = heard.get(event) ?? new Set()
    heard.set(event, fns.add(fn as (data: unknown) => void))
    return () => fns.delete(fn as (data: unknown) => void)
  })
  const tell = (event: string, data: unknown) =>
    act(async () => {
      for (const fn of heard.get(event) ?? []) fn(data)
    })
  let accepted = 3
  let asked = 0
  vi.spyOn(client, "request").mockImplementation(async (op) => {
    if (op !== "inbox.status") return {} as never
    asked++
    const token = {
      id: "t1",
      name: "Builds",
      agent: false,
      routineId: null,
      routineName: null,
      rate: 1,
      burst: 5,
      createdAt: "2026-12-20T10:00:00Z",
      lastUsedAt: null,
      last24h: { accepted, rejected: 0 },
      recent: [],
    }
    return { address: { url: "https://example.test/i", recipient: "age1x" }, tokens: [token] } as never
  })
  const model = new AppModel(client)
  await tell("tasks", { rev: 1, tasks: [], attention: [], gates: [], inboxStamp: 0 })
  let redrawn = 0
  model.tasks.subscribe(() => redrawn++)
  root = createRoot(container)
  await act(async () => root?.render(<InboxConnector model={model} />))
  expect(container.textContent).toContain("3 delivered")

  accepted = 4
  const before = asked
  redrawn = 0
  await tell("tasks.patch", { from: 1, rev: 2, inboxStamp: 1 })
  expect(container.textContent).toContain("4 delivered")
  expect(asked).toBe(before + 1)
  expect(redrawn).toBe(0)
  await tell("tasks.patch", { from: 2, rev: 3, gates: [] })
  expect(asked).toBe(before + 1)
  await act(async () => root?.render(null))
  await tell("tasks.patch", { from: 3, rev: 4, inboxStamp: 2 })
  expect(asked).toBe(before + 1)
})
