// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { locale } from "rove-web/src/i18n/index.ts"
import { useStillWaiting } from "rove-web/src/inbox/handle-all.ts"
import { InboxPage } from "rove-web/src/inbox/inbox-page.tsx"
import { InboxDialog } from "rove-web/src/inbox/inbox-view.tsx"
import { pendingCount } from "rove-web/src/inbox/inbox.ts"
import { AppModel } from "rove-web/src/model.ts"
import { useStore } from "rove-web/src/store.ts"
import { toasts } from "rove-web/src/ui.ts"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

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
function Count({ model }: { model: AppModel }) {
  return <output data-count>{pendingCount(useStillWaiting(useStore(model.tasks)), {})}</output>
}
const pages = {
  phone: {
    page: InboxPage,
    rows: "[data-inbox-row]",
    press: () => document.querySelector<HTMLElement>("[data-inbox-handle-all]")?.click(),
  },
  desktop: {
    page: InboxDialog,
    rows: "li",
    press: () => [...document.querySelectorAll("button")].find((one) => one.textContent === "Handle all")?.click(),
  },
}
const show = async (model: AppModel, Page: typeof InboxPage | null) => {
  root ??= createRoot(container)
  await act(async () =>
    root?.render(
      <>
        <Count model={model} />
        {Page && <Page model={model} />}
      </>,
    ),
  )
}
const leave = async () => {
  await act(async () => root?.unmount())
  root = undefined
}
beforeEach(() => void vi.useFakeTimers())
afterEach(async () => {
  await act(async () => vi.runOnlyPendingTimersAsync())
  await leave()
  vi.useRealTimers()
  vi.restoreAllMocks()
})
const later = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms))
const count = () => document.querySelector("[data-count]")?.textContent
const undo = () => act(async () => toasts.get()[0]?.action?.run?.())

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

describe.each(["phone", "desktop"] as const)("Handle all on the %s", (where) => {
  const { page, rows: row, press } = pages[where]
  const rows = () => document.querySelectorAll(row).length
  const handleAll = () => act(async () => press())

  test("the rows and the count go at once, nothing asks, and the rows are sent after 5 seconds", async () => {
    const { model, handled } = inbox(`${where}-sent`)
    await show(model, page)
    expect([rows(), count()]).toEqual([2, "2"])
    await handleAll()
    expect([rows(), count()]).toEqual([0, "0"])
    expect(toasts.get()).toHaveLength(1)
    await later(4900)
    expect(handled).toEqual([])
    await later(200)
    expect([...handled].sort()).toEqual([`${where}-sent-one`, `${where}-sent-two`])
  })

  test("closing the Inbox sends nothing, and Undo still brings the rows back", async () => {
    const { model, handled } = inbox(`${where}-closed`)
    await show(model, page)
    await handleAll()
    await show(model, null)
    expect([handled, count()]).toEqual([[], "0"])
    await undo()
    expect(count()).toBe("2")
    await show(model, page)
    expect(rows()).toBe(2)
    await later(6000)
    expect(handled).toEqual([])
  })

  test("a row the server refuses comes back with a notice", async () => {
    const { model, handled } = inbox(`${where}-refused`, [`${where}-refused-two`])
    await show(model, page)
    await handleAll()
    await later(5000)
    expect(handled).toEqual([`${where}-refused-one`])
    expect(toasts.get().map((item) => item.text)).toEqual(["Couldn't handle 1. Back in the Inbox."])
    expect(rows()).toBe(1)
  })
})

test("a row names a branch somebody chose, and leaves out one that Rove made up", async () => {
  const { model } = inbox("names")
  const task = (id: string, branch: string, title: string) => ({ id, label: title, title, branch, repo: "/w/a", kind: "task" })
  const tasks = [
    task("01HXF8V068", "task-f8v068", "修复登录"),
    task("01HXAAAAAA", "10-30-21-00", "提醒我开会"),
    task("01HXBBBBBB", "refund-signatures", "核对退款"),
  ]
  const attention = tasks.map(({ id }, at) => ({ episodeKey: id, taskId: id, tabId: null, state: "turn_failed", at: at + 1 }))
  model.tasks.set({ tasks, gates: [], attention } as never)
  await show(model, pages.desktop.page)
  const lines = [...document.querySelectorAll(pages.desktop.rows)].map((row) => row.textContent)
  expect(lines).toHaveLength(3)
  expect(lines.join("\n")).not.toMatch(/f8v068|10-30/)
  expect(lines.find((line) => line?.includes("核对退款"))).toContain("a · refund-signatures")
})

test.each(["phone", "desktop"] as const)("a row just handled goes and is no recent session until the %s Inbox is opened again", async (where) => {
  const { page, rows } = pages[where]
  const { model } = inbox(`${where}-gone`)
  const ids = ["one", "two"].map((id) => `${where}-gone-${id}`)
  model.visits.set(ids.map((taskId, at) => ({ taskId, tabId: null, at })) as never)
  const payload = model.tasks.get()
  const shown = () => [...document.querySelectorAll(rows)].map((row) => ids.find((id) => row.textContent?.includes(id)))
  const waiting = async (keep: readonly string[]) => {
    const attention = payload?.attention.filter((row) => keep.includes(row.taskId ?? ""))
    await act(async () => model.tasks.set({ ...payload, attention } as never))
    await later(1000)
  }
  await show(model, page)
  expect(shown().sort()).toEqual(ids)
  await waiting([ids[1] as string])
  expect(shown()).toEqual([ids[1]])
  await waiting(ids)
  expect(shown().sort()).toEqual(ids)
  await waiting([])
  expect(shown()).toEqual([])
  await show(model, null)
  await show(model, page)
  expect(shown().sort()).toEqual(ids)
})

test("a session with several visited tabs stands once under Recent, where it was last", async () => {
  const { model } = inbox("recent")
  const tab = (id: string) => ({ id, title: `${id} title`, kind: "engine" })
  model.tasks.set({ ...model.tasks.get(), attention: [] } as never)
  model.tabs.set({ "recent-one": [tab("tab-1"), tab("tab-2")], "recent-two": [tab("tab-1")] } as never)
  const visit = (taskId: string, tabId: string | null, at: number) => ({ taskId, tabId, at })
  model.visits.set([visit("recent-one", "tab-2", 4), visit("recent-two", "tab-1", 3), visit("recent-one", "tab-1", 2), visit("recent-one", null, 1)] as never)
  await show(model, pages.desktop.page)
  const lines = [...document.querySelectorAll(pages.desktop.rows)].map((row) => row.textContent)
  expect(lines).toHaveLength(2)
  expect(lines[0]).toContain("tab-2 title")
  expect(lines[1]).toContain("recent-two")
})
