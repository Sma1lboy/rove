// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { locale } from "rove-web/src/i18n/index.ts"
import { InboxPage } from "rove-web/src/inbox/inbox-page.tsx"
import { AppModel } from "rove-web/src/model.ts"
import { toasts } from "rove-web/src/ui.ts"
import { afterEach, expect, test, vi } from "vitest"

vi.hoisted(() => {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: () => null, setItem() {}, removeItem() {} },
  })
  window.matchMedia = ((query: string) => ({
    matches: query.includes("max-width"),
    addEventListener() {},
    removeEventListener() {},
  })) as never
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
})

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined
const show = async (model: AppModel) => {
  root = createRoot(container)
  await act(async () => root?.render(<InboxPage model={model} />))
}
const leave = async () => {
  await act(async () => root?.unmount())
  root = undefined
}
afterEach(async () => {
  await leave()
  vi.restoreAllMocks()
})

const rows = () => document.querySelectorAll("[data-inbox-row]").length
const handleAll = () => act(async () => document.querySelector<HTMLElement>("[data-inbox-handle-all]")?.click())

function inbox(name: string, refused: string[] = []) {
  locale.set("en")
  toasts.set([])
  const handled: string[] = []
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation(((op: string, args: { key?: string; action?: string }) => {
    if (op !== "attention.update" || args.action !== "handle") return new Promise(() => {})
    if (refused.includes(args.key ?? "")) return Promise.reject(new Error("refused"))
    handled.push(args.key ?? "")
    return Promise.resolve({ updated: true })
  }) as never)
  const model = new AppModel(client)
  const ids = ["one", "two"].map((id) => `${name}-${id}`)
  model.tasks.set({
    tasks: ids.map((id) => ({ id, label: id, branch: id, repo: "/w/a", kind: "task" })),
    gates: [],
    attention: ids.map((id, at) => ({ episodeKey: id, taskId: id, tabId: null, state: "turn_failed", unread: true, at: at + 1 })),
  } as never)
  return { model, handled }
}

test("leaving right after Handle all handles the rows, and they are not there on coming back", async () => {
  const { model, handled } = inbox("left")
  await show(model)
  expect(rows()).toBe(2)
  await handleAll()
  expect(handled).toEqual([])
  await leave()
  expect([...handled].sort()).toEqual(["left-one", "left-two"])
  expect(toasts.get()).toEqual([])
  await show(model)
  expect(rows()).toBe(0)
})

test("a row the server refuses comes back with a notice", async () => {
  const { model, handled } = inbox("refused", ["refused-two"])
  await show(model)
  await handleAll()
  await leave()
  expect(handled).toEqual(["refused-one"])
  expect(toasts.get().map((item) => item.text)).toEqual(["Couldn't handle 1. Back in the Inbox."])
  await show(model)
  expect(rows()).toBe(1)
})

test("Undo while still on the page puts the rows back and handles nothing", async () => {
  const { model, handled } = inbox("undone")
  await show(model)
  await handleAll()
  expect(rows()).toBe(0)
  await act(async () => toasts.get()[0]?.action?.run?.())
  expect(rows()).toBe(2)
  await leave()
  expect(handled).toEqual([])
})
